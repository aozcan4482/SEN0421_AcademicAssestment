'use strict';

/**
 * Findings and CAPA (DÖF) tasks (AUD-FR-12, AUD-FR-14 ... 18).
 *
 *  - When an audit is completed, every nonconforming answer becomes a
 *    finding linked to its question and clause, and a CAPA task is opened
 *    for it with an AI-suggested root cause and action (AUD-NFR-04).
 *  - The auditor adjusts severity and description, and the suggestion.
 *  - The task owner (an administrator) records progress; only the auditor
 *    verifies or reopens a completed task.
 *  - The audit is closed when all its tasks are verified.
 * All changes are written to the audit log (AUD-NFR-05).
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const { suggestCapa } = require('./ai/capaSuggester');
const evidenceService = require('./evidenceService');
const HttpError = require('../utils/HttpError');

const DUE_SOON_DAYS = 3;

const CAPA_COLUMNS = `ca.capa_id, ca.finding_id, ca.root_cause, ca.action, ca.suggested_by,
  ca.owner_id, o.name AS owner_name, ca.due_date::text AS due_date, ca.state,
  ca.created_at, ca.updated_at, ca.verified_by, ca.verified_at,
  f.audit_id, f.severity, f.description AS finding_description,
  c.clause_no, a.title AS audit_title, a.auditor_id, a.status AS audit_status,
  (ca.state NOT IN ('Completed', 'Verified') AND ca.due_date < CURRENT_DATE) AS overdue,
  (ca.state NOT IN ('Completed', 'Verified')
     AND ca.due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ${DUE_SOON_DAYS}) AS due_soon`;
const CAPA_FROM = `corrective_actions ca
  JOIN findings f USING (finding_id)
  JOIN audits a ON a.audit_id = f.audit_id
  JOIN regulation_clauses c ON c.clause_id = f.clause_id
  LEFT JOIN users o ON o.user_id = ca.owner_id`;

function log(client, actor, action, entityType, entityId, extra = {}) {
  return auditRepository.insert(
    { actorUserId: actor, action, entityType, entityId, ...extra },
    client
  );
}

// --- Creation at audit completion ---------------------------------------------

/** Nonconforming answers of an audit with the texts needed for suggestions. */
async function nonconformingAnswers(client, auditId) {
  const { rows } = await client.query(
    `SELECT x.question_id, x.source, x.note, x.details, q.text AS question, q.clause_id,
            c.clause_no, c.text AS clause_text
       FROM audit_answers x
       JOIN audit_questions q ON q.question_id = x.question_id
       JOIN regulation_clauses c ON c.clause_id = q.clause_id
      WHERE x.audit_id = $1 AND x.result = 'nonconforming'
      ORDER BY q.position`,
    [auditId]
  );
  return rows.map((r) => ({
    ...r,
    description:
      r.source === 'auto'
        ? `${r.question} – ${(r.details?.violations || []).length} record(s) do not meet the requirement.`
        : r.note?.trim() || r.question,
  }));
}

/** Suggestions are prepared before the completing transaction (no lock held while waiting). */
async function prepareSuggestions(auditId) {
  const answers = await nonconformingAnswers(db, auditId);
  return suggestCapa(
    answers.map((a) => ({
      ref: String(a.question_id),
      clause_no: a.clause_no,
      clause_text: a.clause_text.slice(0, 1500),
      question: a.question,
      description: a.description,
    }))
  );
}

/** Called inside the transaction that completes the audit. */
async function createForAudit(client, auditId, userId, suggestions) {
  const answers = await nonconformingAnswers(client, auditId);
  for (const a of answers) {
    const {
      rows: [finding],
    } = await client.query(
      `INSERT INTO findings (audit_id, question_id, clause_id, description)
       VALUES ($1, $2, $3, $4) RETURNING finding_id`,
      [auditId, a.question_id, a.clause_id, a.description.slice(0, 2000)]
    );
    let s = suggestions.get(String(a.question_id));
    if (!s) {
      s = (
        await suggestCapa([
          {
            ref: 'x',
            clause_no: a.clause_no,
            clause_text: '',
            question: a.question,
            description: '',
          },
        ])
      ).get('x');
    }
    const {
      rows: [capa],
    } = await client.query(
      `INSERT INTO corrective_actions (finding_id, root_cause, action, suggested_by)
       VALUES ($1, $2, $3, $4) RETURNING capa_id`,
      [finding.finding_id, s.root_cause, s.action, s.suggested_by]
    );
    await log(client, userId, 'FINDING_CREATED', 'finding', finding.finding_id, {
      details: { audit_id: auditId, question_id: a.question_id },
    });
    await log(client, userId, 'CAPA_CREATED', 'capa', capa.capa_id, {
      details: { finding_id: finding.finding_id, suggested_by: s.suggested_by },
    });
  }
  return answers.length;
}

// --- Findings -------------------------------------------------------------------

async function listForAudit(auditId, client = db) {
  const { rows: findings } = await client.query(
    `SELECT f.finding_id, f.audit_id, f.question_id, q.text AS question, f.clause_id, c.clause_no,
            f.severity, f.description, f.created_at, f.updated_at
       FROM findings f
       JOIN audit_questions q ON q.question_id = f.question_id
       JOIN regulation_clauses c ON c.clause_id = f.clause_id
      WHERE f.audit_id = $1 ORDER BY q.position`,
    [auditId]
  );
  const { rows: tasks } = await client.query(
    `SELECT ${CAPA_COLUMNS} FROM ${CAPA_FROM} WHERE f.audit_id = $1 ORDER BY ca.capa_id`,
    [auditId]
  );
  return findings.map((f) => ({ ...f, capa: tasks.filter((t) => t.finding_id === f.finding_id) }));
}

async function updateFinding(findingId, data, user) {
  return db.withActor(user.userId, async (client) => {
    const {
      rows: [f],
    } = await client.query(
      `SELECT f.*, a.auditor_id, a.status AS audit_status
         FROM findings f JOIN audits a USING (audit_id) WHERE f.finding_id = $1 FOR UPDATE OF f`,
      [findingId]
    );
    if (!f) throw new HttpError(404, 'Finding not found');
    if (f.auditor_id !== user.userId)
      throw new HttpError(403, 'Only the auditor can change findings');
    if (f.audit_status === 'Closed') throw new HttpError(409, 'The audit is closed');
    const next = {
      severity: data.severity ?? f.severity,
      description: data.description ?? f.description,
    };
    await client.query(
      'UPDATE findings SET severity = $2, description = $3, updated_at = NOW() WHERE finding_id = $1',
      [findingId, next.severity, next.description]
    );
    await log(client, user.userId, 'FINDING_UPDATED', 'finding', findingId, {
      oldValue: { severity: f.severity, description: f.description },
      newValue: next,
    });
    return { ...f, ...next };
  });
}

async function closeAudit(auditId, user) {
  await db.withActor(user.userId, async (client) => {
    const {
      rows: [a],
    } = await client.query('SELECT auditor_id, status FROM audits WHERE audit_id = $1 FOR UPDATE', [
      auditId,
    ]);
    if (!a) throw new HttpError(404, 'Audit not found');
    if (a.auditor_id !== user.userId)
      throw new HttpError(403, 'Only the assigned auditor can close the audit');
    if (a.status !== 'Completed') throw new HttpError(409, 'Only a completed audit can be closed');
    const {
      rows: [{ open }],
    } = await client.query(
      `SELECT COUNT(*)::int AS open FROM corrective_actions ca JOIN findings f USING (finding_id)
        WHERE f.audit_id = $1 AND ca.state <> 'Verified'`,
      [auditId]
    );
    if (open > 0) throw new HttpError(409, `${open} CAPA task(s) are not verified yet`);
    await client.query(
      `UPDATE audits SET status = 'Closed', closed_at = NOW() WHERE audit_id = $1`,
      [auditId]
    );
    await log(client, user.userId, 'AUDIT_CLOSED', 'audit', auditId);
  });
}

// --- CAPA tasks ------------------------------------------------------------------

/**
 * Administrators see every task (or only theirs with mine=true);
 * auditors see the tasks of their own audits.
 */
async function listCapa(user, { mine, overdue, state } = {}) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (user.role === 'Auditor') add('a.auditor_id = ?', user.userId);
  else if (mine) add('ca.owner_id = ?', user.userId);
  if (state) add('ca.state = ?', state);
  if (overdue)
    where.push(`ca.state NOT IN ('Completed', 'Verified') AND ca.due_date < CURRENT_DATE`);
  const { rows } = await db.query(
    `SELECT ${CAPA_COLUMNS} FROM ${CAPA_FROM}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ca.due_date NULLS LAST, ca.capa_id`,
    params
  );
  return rows;
}

async function findCapa(client, capaId, lock = false) {
  const {
    rows: [capa],
  } = await client.query(
    `SELECT ${CAPA_COLUMNS} FROM ${CAPA_FROM} WHERE ca.capa_id = $1 ${lock ? 'FOR UPDATE OF ca' : ''}`,
    [capaId]
  );
  if (!capa) throw new HttpError(404, 'CAPA task not found');
  return capa;
}

function assertCanView(capa, user) {
  if (user.role === 'Auditor' && capa.auditor_id !== user.userId) {
    throw new HttpError(403, 'This task belongs to another auditor’s audit');
  }
}

async function getCapa(capaId, user) {
  const capa = await findCapa(db, capaId);
  assertCanView(capa, user);
  const { rows: updates } = await db.query(
    `SELECT u.update_id, u.author_id, w.name AS author_name, u.note, u.state_from, u.state_to, u.created_at
       FROM capa_updates u LEFT JOIN users w ON w.user_id = u.author_id
      WHERE u.capa_id = $1 ORDER BY u.created_at, u.update_id`,
    [capaId]
  );
  const evidence = await evidenceService.listForCapa(capaId);
  return { ...capa, updates, evidence };
}

/** Auditor or administrator edits the plan: root cause, action, owner, due date. */
async function updateCapa(capaId, data, user) {
  await db.withActor(user.userId, async (client) => {
    const capa = await findCapa(client, capaId, true);
    assertCanView(capa, user);
    if (capa.state === 'Verified') throw new HttpError(409, 'A verified task cannot be changed');
    if (data.owner_id !== undefined && data.owner_id !== null) {
      const {
        rows: [owner],
      } = await client.query('SELECT role, is_active FROM users WHERE user_id = $1', [
        data.owner_id,
      ]);
      if (!owner || owner.role !== 'Admin' || !owner.is_active) {
        throw new HttpError(400, 'The owner must be an active administrator');
      }
    }
    const before = {
      root_cause: capa.root_cause,
      action: capa.action,
      owner_id: capa.owner_id,
      due_date: capa.due_date,
    };
    const next = { ...before, ...data };
    if (capa.state !== 'Open' && (!next.owner_id || !next.due_date)) {
      throw new HttpError(409, 'A started task must keep its owner and due date');
    }
    await client.query(
      `UPDATE corrective_actions SET root_cause = $2, action = $3, owner_id = $4, due_date = $5,
              updated_at = NOW() WHERE capa_id = $1`,
      [capaId, next.root_cause, next.action, next.owner_id, next.due_date]
    );
    await log(client, user.userId, 'CAPA_UPDATED', 'capa', capaId, {
      oldValue: before,
      newValue: next,
    });
  });
  return getCapa(capaId, user);
}

async function changeState(client, capa, to, note, user) {
  await client.query(
    `UPDATE corrective_actions
        SET state = $2::varchar,
            verified_by = CASE WHEN $2::varchar = 'Verified' THEN $3::int ELSE verified_by END,
            verified_at = CASE WHEN $2::varchar = 'Verified' THEN NOW() ELSE verified_at END
      WHERE capa_id = $1`,
    [capa.capa_id, to, user.userId]
  );
  await client.query(
    `INSERT INTO capa_updates (capa_id, author_id, note, state_from, state_to) VALUES ($1, $2, $3, $4, $5)`,
    [capa.capa_id, user.userId, note, capa.state, to]
  );
  await log(client, user.userId, 'CAPA_STATE_CHANGED', 'capa', capa.capa_id, {
    oldValue: { state: capa.state },
    newValue: { state: to },
    details: { note },
  });
}

const OWNER_MOVES = { Open: 'In Progress', Reopened: 'In Progress', 'In Progress': 'Completed' };

/** The owner records a progress note, optionally moving the task forward. */
async function addProgress(capaId, { note, state }, user) {
  await db.withActor(user.userId, async (client) => {
    const capa = await findCapa(client, capaId, true);
    if (capa.owner_id !== user.userId)
      throw new HttpError(403, 'Only the task owner records progress');
    if (state) {
      if (OWNER_MOVES[capa.state] !== state) {
        throw new HttpError(409, `The task cannot move from ${capa.state} to ${state}`);
      }
      if (!capa.due_date) throw new HttpError(409, 'Set a due date before starting the task');
      await changeState(client, capa, state, note, user);
    } else {
      if (capa.state === 'Verified') throw new HttpError(409, 'The task is verified');
      await client.query(
        'INSERT INTO capa_updates (capa_id, author_id, note) VALUES ($1, $2, $3)',
        [capaId, user.userId, note]
      );
      await log(client, user.userId, 'CAPA_UPDATED', 'capa', capaId, { details: { note } });
    }
  });
  return getCapa(capaId, user);
}

/** Only the auditor of the audit verifies or reopens a completed task (AUD-FR-16). */
async function review(capaId, decision, note, user) {
  await db.withActor(user.userId, async (client) => {
    const capa = await findCapa(client, capaId, true);
    if (capa.auditor_id !== user.userId) {
      throw new HttpError(403, 'Only the auditor of the audit can verify or reopen the task');
    }
    if (capa.state !== 'Completed')
      throw new HttpError(409, 'Only a completed task can be reviewed');
    await changeState(client, capa, decision, note, user);
  });
  return getCapa(capaId, user);
}

module.exports = {
  prepareSuggestions,
  createForAudit,
  listForAudit,
  updateFinding,
  closeAudit,
  listCapa,
  getCapa,
  updateCapa,
  addProgress,
  verify: (id, note, user) => review(id, 'Verified', note, user),
  reopen: (id, note, user) => review(id, 'Reopened', note, user),
};
