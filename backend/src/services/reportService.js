'use strict';

/**
 * Project evaluation report (PDF).
 *
 * The report lists the project, the rubric, every jury member's scores per
 * student, the weighted totals and the final results, and states whether the
 * results are published and whether the audit log chain is intact at the time
 * of generation. Generating a report is itself an audited action.
 * Fonts: DejaVu Sans (bundled in assets/fonts) so Turkish characters print
 * correctly.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const { calculateStudentScore } = require('./scoringService');
const HttpError = require('../utils/HttpError');

const FONT = path.resolve(__dirname, '../../assets/fonts/DejaVuSans.ttf');
const FONT_BOLD = path.resolve(__dirname, '../../assets/fonts/DejaVuSans-Bold.ttf');

async function loadReportData(projectId) {
  const {
    rows: [project],
  } = await db.query(
    `SELECT p.project_id, p.project_name, p.description, p.exam_datetime, p.status,
            p.results_published, p.results_published_at, adv.name AS advisor_name
       FROM projects p LEFT JOIN users adv ON adv.user_id = p.advisor_id
      WHERE p.project_id = $1`,
    [projectId]
  );
  if (!project) throw new HttpError(404, 'Project not found');

  const [criteria, members, juries, evaluations, results, chain] = await Promise.all([
    db.query(
      'SELECT criteria_id, criteria_name, weight::float AS weight FROM criteria ORDER BY criteria_id'
    ),
    db.query(
      `SELECT u.user_id AS student_id, u.name, u.cats_username AS username
         FROM project_members m JOIN users u ON u.user_id = m.student_id
        WHERE m.project_id = $1 ORDER BY u.name`,
      [projectId]
    ),
    db.query(
      `SELECT u.user_id AS jury_id, u.name, j.is_completed
         FROM jury_assignments j JOIN users u ON u.user_id = j.jury_id
        WHERE j.project_id = $1 ORDER BY u.name`,
      [projectId]
    ),
    db.query(
      `SELECT jury_id, student_id, criteria_id, score, is_submitted
         FROM evaluations WHERE project_id = $1`,
      [projectId]
    ),
    db.query(
      `SELECT student_id, total_weighted_score::float AS final_score, generated_at
         FROM final_results WHERE project_id = $1`,
      [projectId]
    ),
    db.query('SELECT verify_audit_chain() AS broken'),
  ]);

  return {
    project,
    criteria: criteria.rows,
    members: members.rows,
    juries: juries.rows,
    evaluations: evaluations.rows,
    results: results.rows,
    auditChainIntact: chain.rows[0].broken === null,
  };
}

const fmtDate = (d) =>
  d ? new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '-';

/** Draws a simple table; returns nothing, moves the cursor below it. */
function table(doc, headers, rows, widths) {
  const x0 = doc.page.margins.left;
  const rowHeight = 18;
  const drawRow = (cells, bold) => {
    if (doc.y + rowHeight > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    let x = x0;
    doc.font(bold ? 'bold' : 'regular').fontSize(9);
    cells.forEach((cell, i) => {
      doc.text(String(cell), x + 3, y + 4, {
        width: widths[i] - 6,
        ellipsis: true,
        lineBreak: false,
      });
      x += widths[i];
    });
    doc
      .moveTo(x0, y + rowHeight)
      .lineTo(x0 + widths.reduce((a, b) => a + b, 0), y + rowHeight)
      .strokeColor('#cccccc')
      .lineWidth(0.5)
      .stroke();
    doc.x = x0;
    doc.y = y + rowHeight;
  };
  drawRow(headers, true);
  rows.forEach((r) => drawRow(r, false));
  doc.moveDown(0.8);
}

function render(data) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    info: { Title: `Evaluation report – ${data.project.project_name}` },
  });
  doc.registerFont('regular', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const { project, criteria, members, juries, evaluations, results } = data;

  doc.font('bold').fontSize(16).fillColor('#B0121A').text('Project Evaluation Report');
  doc.moveDown(0.3).font('regular').fontSize(10).fillColor('#333333');
  doc.text(`Project: ${project.project_name}`);
  doc.text(`Advisor: ${project.advisor_name || '-'}`);
  doc.text(`Exam date: ${fmtDate(project.exam_datetime)}`);
  doc.text(`Status: ${project.status}`);
  doc.text(
    `Results: ${project.results_published ? `published on ${fmtDate(project.results_published_at)}` : 'not published'}`
  );
  if (project.description) doc.moveDown(0.3).text(project.description);
  doc.moveDown();

  doc.font('bold').fontSize(12).text('Evaluation criteria');
  doc.moveDown(0.3);
  table(
    doc,
    ['Code', 'Criterion', 'Weight'],
    criteria.map((c, i) => [`C${i + 1}`, c.criteria_name, `${Math.round(c.weight * 100)}%`]),
    [50, 330, 115]
  );

  doc.font('bold').fontSize(12).text('Scores');
  doc.moveDown(0.3);
  const short = criteria.map((c, i) => `C${i + 1}`);
  for (const student of members) {
    const own = evaluations.filter((e) => e.student_id === student.student_id);
    const calc = calculateStudentScore(own, criteria);
    const final = results.find((r) => r.student_id === student.student_id);
    doc.font('bold').fontSize(10).text(`${student.name} (${student.username})`);
    doc.moveDown(0.2);
    const rows = juries.map((j) => {
      const scores = criteria.map((c) => {
        const e = own.find((x) => x.jury_id === j.jury_id && x.criteria_id === c.criteria_id);
        return e ? `${e.score}${e.is_submitted ? '' : '*'}` : '-';
      });
      const total = calc.juryTotals.find((t) => t.jury_id === j.jury_id);
      return [j.name, ...scores, total ? total.total.toFixed(2) : '-'];
    });
    const width = Math.floor(255 / criteria.length);
    table(doc, ['Jury member', ...short, 'Total'], rows, [150, ...criteria.map(() => width), 90]);
    doc
      .font('regular')
      .fontSize(10)
      .text(`Final score: ${final ? final.final_score.toFixed(2) : 'not calculated'}`);
    doc.moveDown();
  }
  if (members.length === 0) doc.font('regular').fontSize(10).text('No members assigned.');

  doc.moveDown();
  doc
    .font('regular')
    .fontSize(8)
    .fillColor('#666666')
    .text('* draft score, not submitted. Totals count only fully submitted score sets.')
    .text(`Audit log integrity at generation: ${data.auditChainIntact ? 'intact' : 'BROKEN'}`)
    .text(`Generated: ${fmtDate(new Date())} · Academic Assessment & Audit Management System`);
  return doc;
}

/** Builds the PDF and returns it as a Buffer. */
async function generateProjectReport(projectId, adminId) {
  const data = await loadReportData(projectId);
  const doc = render(data);
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', resolve);
    doc.on('error', reject);
  });
  doc.end();
  await done;
  const pdf = Buffer.concat(chunks);

  await auditRepository.insert({
    actorUserId: adminId,
    action: 'REPORT_GENERATED',
    entityType: 'project',
    entityId: projectId,
    projectId,
    details: { bytes: pdf.length, results_published: data.project.results_published },
  });
  return { pdf, fileName: `evaluation-report-project-${projectId}.pdf` };
}

module.exports = { generateProjectReport };
