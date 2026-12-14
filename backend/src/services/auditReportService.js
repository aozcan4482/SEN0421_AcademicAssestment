'use strict';

/**
 * Audit report (AUD-FR-13): questions, answers, findings with their CAPA
 * tasks and the compliance rate, as a PDF. Available once the audit is
 * completed. Generating it is written to the audit log.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const auditExecution = require('./auditExecutionService');
const evidenceService = require('./evidenceService');
const HttpError = require('../utils/HttpError');
const { createDoc, table, fmtDate, toBuffer } = require('../utils/pdf');

const RESULT = { compliant: 'Compliant', nonconforming: 'Nonconforming', not_applicable: 'N/A' };
const day = (d) => (d ? String(d).slice(0, 10) : '-');

function render({ audit, summary, questions, findings }, evidence, chainIntact) {
  const doc = createDoc(`Audit report – ${audit.title}`);

  doc.font('bold').fontSize(16).fillColor('#B0121A').text('Audit Report');
  doc.moveDown(0.3).font('regular').fontSize(10).fillColor('#333333');
  doc.text(`Audit: ${audit.title}`);
  doc.text(`Regulation: ${audit.regulation_title} (version ${audit.regulation_version})`);
  doc.text(
    `Scope: projects examined between ${day(audit.period_start)} and ${day(audit.period_end)}`
  );
  doc.text(`Auditor: ${audit.auditor_name}`);
  doc.text(
    `Status: ${audit.status} · started ${fmtDate(audit.started_at)} · completed ${fmtDate(audit.completed_at)}`
  );
  doc.moveDown(0.5);
  doc
    .font('bold')
    .fontSize(12)
    .text(
      `Compliance rate: ${summary.compliance_rate === null ? 'n/a' : `${summary.compliance_rate}%`}`
    );
  doc
    .font('regular')
    .fontSize(10)
    .text(
      `${summary.total} questions · ${summary.compliant} compliant · ${summary.nonconforming} nonconforming · ${summary.not_applicable} not applicable`
    );
  doc.moveDown();

  doc.font('bold').fontSize(12).text('Questions and answers');
  doc.moveDown(0.3);
  table(
    doc,
    ['#', 'Clause', 'Question', 'Type', 'Result', 'Files'],
    questions.map((q, i) => [
      i + 1,
      q.clause_no,
      q.text,
      q.mode === 'auto' ? q.check_type : 'manual',
      RESULT[q.result] || '-',
      evidence.filter((e) => e.question_id === q.question_id).length || '-',
    ]),
    [22, 40, 190, 135, 78, 30]
  );

  doc.font('bold').fontSize(12).text('Findings and corrective actions');
  doc.moveDown(0.3);
  if (findings.length === 0) {
    doc.font('regular').fontSize(10).text('No findings.');
    doc.moveDown();
  }
  findings.forEach((f, i) => {
    if (doc.y > doc.page.height - 160) doc.addPage();
    doc
      .font('bold')
      .fontSize(10)
      .text(`F${i + 1} · Clause ${f.clause_no} · ${f.severity}`);
    doc.font('regular').fontSize(9).text(f.description);
    for (const c of f.capa) {
      doc.moveDown(0.2);
      doc.text(`Root cause: ${c.root_cause}`);
      doc.text(`Action: ${c.action}`);
      doc.text(
        `State: ${c.state} · owner: ${c.owner_name || '-'} · due: ${c.due_date || '-'}${c.overdue ? ' (overdue)' : ''}`
      );
    }
    doc.moveDown(0.6);
  });

  doc.moveDown();
  doc
    .font('regular')
    .fontSize(8)
    .fillColor('#666666')
    .text(
      'Automatic results are produced by predefined checks on system data; records are identified by id.'
    )
    .text(`Audit log integrity at generation: ${chainIntact ? 'intact' : 'BROKEN'}`)
    .text(`Generated: ${fmtDate(new Date())} · Academic Assessment & Audit Management System`);
  return doc;
}

async function generate(auditId, user) {
  const data = await auditExecution.get(auditId, user);
  if (!['Completed', 'Closed'].includes(data.audit.status)) {
    throw new HttpError(409, 'The report is available once the audit is completed');
  }
  const evidence = await evidenceService.listForAudit(auditId);
  const {
    rows: [{ broken }],
  } = await db.query('SELECT verify_audit_chain() AS broken');
  const pdf = await toBuffer(render(data, evidence, broken === null));
  await auditRepository.insert({
    actorUserId: user.userId,
    action: 'AUDIT_REPORT_GENERATED',
    entityType: 'audit',
    entityId: auditId,
    details: { bytes: pdf.length, compliance_rate: data.summary.compliance_rate },
  });
  return { pdf, fileName: `audit-report-${auditId}.pdf` };
}

module.exports = { generate };
