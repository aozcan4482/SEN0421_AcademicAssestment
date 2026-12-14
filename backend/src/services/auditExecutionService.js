'use strict';

/**
 * Audit execution (AUD-FR-09 ... 11).
 *
 *   Planned --start--> In Progress --complete--> Completed
 *
 *  - An administrator creates an audit from an approved question set, with
 *    the audit period (scope: projects examined in that period), an auditor
 *    and an optional planned date.
 *  - The assigned auditor starts the audit, runs the automatic checks and
 *    answers the manual questions. Automatic results cannot be overridden.
 *  - Completing requires an answer for every question and stores the
 *    compliance rate: compliant / (compliant + nonconforming).
 * Every step is written to the audit log (AUD-NFR-05).
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const { runCheck } = require('./audit/checkRunner');
const findingService = require('./findingService');
const evidenceService = require('./evidenceService');
const HttpError = require('../utils/HttpError');

const AUDIT_COLUMNS = `a.audit_id, a.title, a.question_set_id, a.auditor_id, u.name AS auditor_name,
  a.period_start::text AS period_start, a.period_end::text AS period_end,
  a.planned_date::text AS planned_date, a.status, a.compliance_rate::float AS compliance_rate,
  a.created_by, a.created_at, a.started_at, a.completed_at, a.closed_at,
  r.regulation_id, r.title AS regulation_title, r.version AS regulation_version`;
const AUDIT_FROM = `audits a
  JOIN users u ON u.user_id = a.auditor_id
  JOIN question_sets qs ON qs.question_set_id = a.question_set_id
  JOIN regulations r ON r.regulation_id = qs.regulation_id`;

function log(client, actor, action, auditId, details, newValue) {
  return auditRepository.insert(
    { actorUserId: actor, action, entityType: 'audit', entityId: auditId, details, newValue },
    client
  );
}

async function create(data, adminId) {
  return db
    .withActor(adminId, async (client) => {
      const {
        rows: [auditor],
      } = await client.query('SELECT role, is_active FROM users WHERE user_id = $1', [
        data.auditor_id,
      ]);
      if (!auditor || auditor.role !== 'Auditor' || !auditor.is_active) {
        throw new HttpError(400, 'The auditor must be an active Auditor account');
      }
      const {
        rows: [set],
      } = await client.query('SELECT status FROM question_sets WHERE question_set_id = $1', [
        data.question_set_id,
      ]);
      if (!set) throw new HttpError(404, 'Question set not found');
      if (set.status !== 'Approved') {
        throw new HttpError(409, 'An audit can only use an approved question set');
      }
      if (data.period_end < data.period_start) {
        throw new HttpError(400, 'period_end must not be before period_start');
      }
      const {
        rows: [row],
      } = await client.query(
        `INSERT INTO audits (title, question_set_id, auditor_id, period_start, period_end, planned_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING audit_id`,
        [
          data.title,
          data.question_set_id,
          data.auditor_id,
          data.period_start,
          data.period_end,
          data.planned_date ?? null,
          adminId,
        ]
      );
      await log(client, adminId, 'AUDIT_CREATED', row.audit_id, null, {
        title: data.title,
        question_set_id: data.question_set_id,
        auditor_id: data.auditor_id,
        period_start: data.period_start,
        period_end: data.period_end,
      });
      return row.audit_id;
    })
    .then(get);
}

async function list(user) {
  const own = user.role === 'Auditor';
  const { rows } = await db.query(
    `SELECT ${AUDIT_COLUMNS},
            (SELECT COUNT(*)::int FROM audit_questions q WHERE q.question_set_id = a.question_set_id) AS question_count,
            (SELECT COUNT(*)::int FROM audit_answers x WHERE x.audit_id = a.audit_id) AS answered_count,
            (SELECT COUNT(*)::int FROM audit_answers x
              WHERE x.audit_id = a.audit_id AND x.result = 'nonconforming') AS nonconforming_count
       FROM ${AUDIT_FROM}
      ${own ? 'WHERE a.auditor_id = $1' : ''}
      ORDER BY a.created_at DESC`,
    own ? [user.userId] : []
  );
  return rows;
}

async function findAudit(client, auditId, { lock = false } = {}) {
  const {
    rows: [audit],
  } = await client.query(
    `SELECT ${AUDIT_COLUMNS} FROM ${AUDIT_FROM} WHERE a.audit_id = $1 ${lock ? 'FOR UPDATE OF a' : ''}`,
    [auditId]
  );
  if (!audit) throw new HttpError(404, 'Audit not found');
  return audit;
}

/** Auditors may only open their own audits; administrators see all. */
function assertCanView(audit, user) {
  if (user.role === 'Auditor' && audit.auditor_id !== user.userId) {
    throw new HttpError(403, 'This audit is assigned to another auditor');
  }
}

/** Only the assigned auditor conducts the audit. */
function assertConducts(audit, user) {
  if (audit.auditor_id !== user.userId) {
    throw new HttpError(403, 'Only the assigned auditor can conduct this audit');
  }
}

async function questionsWithAnswers(client, audit) {
  const { rows } = await client.query(
    `SELECT q.question_id, q.section, q.position, q.text, q.mode, q.check_type, q.parameters,
            c.clause_id, c.clause_no, c.heading AS clause_heading,
            x.answer_id, x.result, x.source, x.note, x.details, x.answered_by, x.answered_at
       FROM audit_questions q
       JOIN regulation_clauses c ON c.clause_id = q.clause_id
       LEFT JOIN audit_answers x ON x.question_id = q.question_id AND x.audit_id = $1
      WHERE q.question_set_id = $2
      ORDER BY q.position`,
    [audit.audit_id, audit.question_set_id]
  );
  return rows;
}

function summarise(questions) {
  const count = (r) => questions.filter((q) => q.result === r).length;
  const compliant = count('compliant');
  const nonconforming = count('nonconforming');
  return {
    total: questions.length,
    answered: questions.filter((q) => q.result).length,
    compliant,
    nonconforming,
    not_applicable: count('not_applicable'),
    compliance_rate:
      compliant + nonconforming === 0
        ? null
        : Math.round((compliant / (compliant + nonconforming)) * 10000) / 100,
  };
}

async function get(auditId, user) {
  const audit = await findAudit(db, auditId);
  if (user) assertCanView(audit, user);
  const questions = await questionsWithAnswers(db, audit);
  const findings = await findingService.listForAudit(auditId);
  const evidence = await evidenceService.listForAudit(auditId);
  for (const q of questions) q.evidence = evidence.filter((e) => e.question_id === q.question_id);
  return { audit, summary: summarise(questions), questions, findings };
}

async function start(auditId, user) {
  await db.withActor(user.userId, async (client) => {
    const audit = await findAudit(client, auditId, { lock: true });
    assertConducts(audit, user);
    if (audit.status !== 'Planned') throw new HttpError(409, 'Only a planned audit can be started');
    await client.query(
      `UPDATE audits SET status = 'In Progress', started_at = NOW() WHERE audit_id = $1`,
      [auditId]
    );
    await log(client, user.userId, 'AUDIT_STARTED', auditId);
  });
  return get(auditId, user);
}

async function lockInProgress(client, auditId, user) {
  const audit = await findAudit(client, auditId, { lock: true });
  assertConducts(audit, user);
  if (audit.status !== 'In Progress') {
    throw new HttpError(409, 'Answers can only be recorded while the audit is In Progress');
  }
  return audit;
}

async function upsertAnswer(client, auditId, questionId, answer, userId) {
  await client.query(
    `INSERT INTO audit_answers (audit_id, question_id, result, source, note, details, answered_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (audit_id, question_id) DO UPDATE
        SET result = EXCLUDED.result, source = EXCLUDED.source, note = EXCLUDED.note,
            details = EXCLUDED.details, answered_by = EXCLUDED.answered_by, answered_at = NOW()`,
    [
      auditId,
      questionId,
      answer.result,
      answer.source,
      answer.note ?? null,
      JSON.stringify(answer.details ?? {}),
      userId,
    ]
  );
}

/** Runs every automatic question of the audit and stores the results. */
async function runChecks(auditId, user) {
  await db.withActor(user.userId, async (client) => {
    const audit = await lockInProgress(client, auditId, user);
    const questions = (await questionsWithAnswers(client, audit)).filter((q) => q.mode === 'auto');
    const results = [];
    for (const q of questions) {
      const { result, details } = await runCheck(client, audit, q);
      await upsertAnswer(
        client,
        auditId,
        q.question_id,
        { result, source: 'auto', details: { ...details, checked_at: new Date().toISOString() } },
        user.userId
      );
      results.push({ question_id: q.question_id, check_type: q.check_type, result });
    }
    await log(client, user.userId, 'AUDIT_CHECKS_RUN', auditId, { results });
  });
  return get(auditId, user);
}

/** Records the auditor's answer to a manual question. */
async function answer(auditId, questionId, data, user) {
  await db.withActor(user.userId, async (client) => {
    const audit = await lockInProgress(client, auditId, user);
    const {
      rows: [q],
    } = await client.query(
      'SELECT mode FROM audit_questions WHERE question_id = $1 AND question_set_id = $2',
      [questionId, audit.question_set_id]
    );
    if (!q) throw new HttpError(404, 'Question not found in this audit');
    if (q.mode !== 'manual') {
      throw new HttpError(409, 'Automatic questions are answered by running the checks');
    }
    const {
      rows: [before],
    } = await client.query(
      'SELECT result, note FROM audit_answers WHERE audit_id = $1 AND question_id = $2',
      [auditId, questionId]
    );
    await upsertAnswer(client, auditId, questionId, { ...data, source: 'manual' }, user.userId);
    await auditRepository.insert(
      {
        actorUserId: user.userId,
        action: 'AUDIT_ANSWER_RECORDED',
        entityType: 'audit',
        entityId: auditId,
        oldValue: before ?? null,
        newValue: { result: data.result, note: data.note ?? null },
        details: { question_id: questionId },
      },
      client
    );
  });
  return get(auditId, user);
}

async function complete(auditId, user) {
  const pre = await findAudit(db, auditId);
  assertConducts(pre, user);
  if (pre.status !== 'In Progress') {
    throw new HttpError(409, 'Answers can only be recorded while the audit is In Progress');
  }
  // AI suggestions are prepared before the transaction, so no lock is held while waiting.
  const suggestions = await findingService.prepareSuggestions(auditId);
  await db.withActor(user.userId, async (client) => {
    const audit = await lockInProgress(client, auditId, user);
    const summary = summarise(await questionsWithAnswers(client, audit));
    if (summary.answered < summary.total) {
      throw new HttpError(
        409,
        `${summary.total - summary.answered} question(s) are not answered yet`
      );
    }
    await client.query(
      `UPDATE audits SET status = 'Completed', completed_at = NOW(), compliance_rate = $2
        WHERE audit_id = $1`,
      [auditId, summary.compliance_rate]
    );
    const findings = await findingService.createForAudit(client, auditId, user.userId, suggestions);
    await log(client, user.userId, 'AUDIT_COMPLETED', auditId, { ...summary, findings });
  });
  return get(auditId, user);
}

async function listQuestionSets({ status } = {}) {
  const { rows } = await db.query(
    `SELECT s.question_set_id, s.status, s.approved_at, s.generated_at,
            r.regulation_id, r.title AS regulation_title, r.version AS regulation_version,
            (SELECT COUNT(*)::int FROM audit_questions q WHERE q.question_set_id = s.question_set_id) AS question_count
       FROM question_sets s JOIN regulations r USING (regulation_id)
      ${status ? 'WHERE s.status = $1' : ''}
      ORDER BY r.title, s.generated_at DESC`,
    status ? [status] : []
  );
  return rows;
}

module.exports = {
  create,
  list,
  get,
  start,
  runChecks,
  answer,
  complete,
  listQuestionSets,
  findAudit,
  assertCanView,
  assertConducts,
  summarise,
};
