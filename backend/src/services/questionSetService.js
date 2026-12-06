'use strict';

/**
 * Audit question sets (AUD-FR-03 ... AUD-FR-07).
 *
 *  - A set is generated from the clauses of one regulation and stored as a
 *    Draft together with the provider, model and prompt version used.
 *  - While it is a Draft the auditor can edit, add and remove questions;
 *    every change is written to the audit log with old and new values.
 *  - Approval freezes the set. From then on the database itself refuses
 *    changes to its questions; the checks here only give a clear message.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const regulationService = require('./regulationService');
const { generateQuestions, validateParameters } = require('./ai/questionGenerator');
const HttpError = require('../utils/HttpError');

const QUESTION_COLUMNS = `q.question_id, q.question_set_id, q.clause_id, c.clause_no, c.heading AS clause_heading,
                          q.section, q.position, q.text, q.mode, q.check_type, q.parameters, q.source`;

const toJson = (v) => JSON.stringify(v ?? {});

async function generate(regulationId, userId) {
  const regulation = await regulationService.findOrFail(regulationId);
  const clauses = await regulationService.clausesOf(regulationId);
  // The external call happens before the transaction, so no lock is held while waiting.
  const result = await generateQuestions(regulation, clauses);

  const setId = await db.withActor(userId, async (client) => {
    const {
      rows: [set],
    } = await client.query(
      `INSERT INTO question_sets (regulation_id, ai_provider, ai_model, prompt_version, generated_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING question_set_id`,
      [regulationId, result.provider, result.model, result.promptVersion, userId]
    );
    const q = result.questions;
    await client.query(
      `INSERT INTO audit_questions (question_set_id, clause_id, section, position, text, mode, check_type, parameters)
       SELECT $1, * FROM UNNEST($2::int[], $3::text[], $4::int[], $5::text[], $6::text[], $7::text[], $8::jsonb[])`,
      [
        set.question_set_id,
        q.map((x) => x.clause_id),
        q.map((x) => x.section),
        q.map((_, i) => i + 1),
        q.map((x) => x.text),
        q.map((x) => x.mode),
        q.map((x) => x.check_type),
        q.map((x) => toJson(x.parameters)),
      ]
    );
    await auditRepository.insert(
      {
        actorUserId: userId,
        action: 'QUESTION_SET_GENERATED',
        entityType: 'question_set',
        entityId: set.question_set_id,
        details: {
          regulation_id: regulationId,
          provider: result.provider,
          model: result.model,
          prompt_version: result.promptVersion,
          question_count: q.length,
          auto_count: q.filter((x) => x.mode === 'auto').length,
        },
      },
      client
    );
    return set.question_set_id;
  });
  return get(setId);
}

async function get(setId) {
  const {
    rows: [set],
  } = await db.query(
    `SELECT s.*, r.title AS regulation_title, r.version AS regulation_version
       FROM question_sets s JOIN regulations r USING (regulation_id)
      WHERE s.question_set_id = $1`,
    [setId]
  );
  if (!set) throw new HttpError(404, 'Question set not found');
  const { rows: questions } = await db.query(
    `SELECT ${QUESTION_COLUMNS}
       FROM audit_questions q JOIN regulation_clauses c USING (clause_id)
      WHERE q.question_set_id = $1 ORDER BY q.position`,
    [setId]
  );
  return { question_set: set, questions };
}

/** Locks the set for the rest of the transaction and checks it is still a Draft. */
async function lockDraft(client, setId) {
  const {
    rows: [set],
  } = await client.query(
    'SELECT question_set_id, regulation_id, status FROM question_sets WHERE question_set_id = $1 FOR UPDATE',
    [setId]
  );
  if (!set) throw new HttpError(404, 'Question set not found');
  if (set.status === 'Approved') {
    throw new HttpError(409, 'The question set is approved and can no longer be changed');
  }
  return set;
}

async function checkClause(client, set, clauseId) {
  const { rowCount } = await client.query(
    'SELECT 1 FROM regulation_clauses WHERE clause_id = $1 AND regulation_id = $2',
    [clauseId, set.regulation_id]
  );
  if (rowCount === 0) throw new HttpError(400, 'The clause does not belong to this regulation');
}

/** Applies the catalogue rules to mode / check_type / parameters. */
function resolveCheck(mode, checkType, parameters) {
  if (mode === 'manual') return { mode, check_type: null, parameters: {} };
  if (!checkType) throw new HttpError(400, 'An automatic question needs a check_type');
  const clean = validateParameters(checkType, parameters ?? {});
  if (!clean) throw new HttpError(400, `Invalid parameters for check type ${checkType}`);
  return { mode, check_type: checkType, parameters: clean };
}

async function fetchQuestion(client, setId, questionId) {
  const {
    rows: [question],
  } = await client.query(
    `SELECT ${QUESTION_COLUMNS}
       FROM audit_questions q JOIN regulation_clauses c USING (clause_id)
      WHERE q.question_id = $1 AND q.question_set_id = $2`,
    [questionId, setId]
  );
  if (!question) throw new HttpError(404, 'Question not found');
  return question;
}

const pick = (q) => ({
  clause_id: q.clause_id,
  section: q.section,
  text: q.text,
  mode: q.mode,
  check_type: q.check_type,
  parameters: q.parameters,
});

function logChange(client, userId, setId, details, oldValue, newValue) {
  return auditRepository.insert(
    {
      actorUserId: userId,
      action: 'QUESTION_SET_UPDATED',
      entityType: 'question_set',
      entityId: setId,
      oldValue,
      newValue,
      details,
    },
    client
  );
}

async function updateQuestion(setId, questionId, changes, userId) {
  return db.withActor(userId, async (client) => {
    const set = await lockDraft(client, setId);
    const current = await fetchQuestion(client, setId, questionId);
    const next = { ...pick(current), ...changes };
    if (changes.clause_id !== undefined) await checkClause(client, set, changes.clause_id);
    Object.assign(next, resolveCheck(next.mode, next.check_type, next.parameters));

    await client.query(
      `UPDATE audit_questions
          SET clause_id = $3, section = $4, text = $5, mode = $6, check_type = $7, parameters = $8
        WHERE question_id = $1 AND question_set_id = $2`,
      [
        questionId,
        setId,
        next.clause_id,
        next.section,
        next.text,
        next.mode,
        next.check_type,
        toJson(next.parameters),
      ]
    );
    await logChange(
      client,
      userId,
      setId,
      { change: 'question_updated', question_id: questionId },
      pick(current),
      next
    );
    return fetchQuestion(client, setId, questionId);
  });
}

async function addQuestion(setId, data, userId) {
  return db.withActor(userId, async (client) => {
    const set = await lockDraft(client, setId);
    await checkClause(client, set, data.clause_id);
    const check = resolveCheck(data.mode, data.check_type, data.parameters);
    const {
      rows: [row],
    } = await client.query(
      `INSERT INTO audit_questions (question_set_id, clause_id, section, position, text, mode, check_type, parameters, source)
       VALUES ($1, $2, $3,
               (SELECT COALESCE(MAX(position), 0) + 1 FROM audit_questions WHERE question_set_id = $1),
               $4, $5, $6, $7, 'auditor')
       RETURNING question_id`,
      [
        setId,
        data.clause_id,
        data.section,
        data.text,
        check.mode,
        check.check_type,
        toJson(check.parameters),
      ]
    );
    const question = await fetchQuestion(client, setId, row.question_id);
    await logChange(
      client,
      userId,
      setId,
      { change: 'question_added', question_id: row.question_id },
      null,
      pick(question)
    );
    return question;
  });
}

async function deleteQuestion(setId, questionId, userId) {
  return db.withActor(userId, async (client) => {
    await lockDraft(client, setId);
    const current = await fetchQuestion(client, setId, questionId);
    await client.query('DELETE FROM audit_questions WHERE question_id = $1', [questionId]);
    await logChange(
      client,
      userId,
      setId,
      { change: 'question_deleted', question_id: questionId },
      pick(current),
      null
    );
  });
}

async function approve(setId, userId) {
  await db.withActor(userId, async (client) => {
    await lockDraft(client, setId);
    const {
      rows: [{ total, auto }],
    } = await client.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE mode = 'auto')::int AS auto
         FROM audit_questions WHERE question_set_id = $1`,
      [setId]
    );
    if (total === 0)
      throw new HttpError(409, 'A question set without questions cannot be approved');
    await client.query(
      `UPDATE question_sets SET status = 'Approved', approved_by = $2, approved_at = NOW()
        WHERE question_set_id = $1`,
      [setId, userId]
    );
    await auditRepository.insert(
      {
        actorUserId: userId,
        action: 'QUESTION_SET_APPROVED',
        entityType: 'question_set',
        entityId: setId,
        details: { question_count: total, auto_count: auto },
      },
      client
    );
  });
  return get(setId);
}

module.exports = { generate, get, updateQuestion, addQuestion, deleteQuestion, approve };
