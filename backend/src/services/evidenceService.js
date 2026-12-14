'use strict';

/**
 * Evidence files for audit answers and CAPA tasks (AUD-FR-11, AUD-FR-16).
 *
 *  - Answer evidence: added by the assigned auditor while the audit is
 *    In Progress.
 *  - CAPA evidence: added by the task owner or the auditor until the task
 *    is verified.
 * Files go through the same secure upload checks as regulations (PDF or
 * text, size limit, content check) and are stored under random names.
 * Downloads follow the visibility rules of the audit.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const fileStorage = require('./fileStorage');
const HttpError = require('../utils/HttpError');

const PUBLIC_COLUMNS = `evidence_id, audit_id, question_id, capa_id, original_name, mime_type,
  size_bytes, sha256, uploaded_by, uploaded_at`;

async function store(file, target, userId) {
  const storedName = await fileStorage.save(file.buffer, file.extension);
  try {
    return await db.withActor(userId, async (client) => {
      const {
        rows: [row],
      } = await client.query(
        `INSERT INTO evidence_files (audit_id, question_id, capa_id, original_name, stored_name,
                                     mime_type, size_bytes, sha256, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${PUBLIC_COLUMNS}`,
        [
          target.auditId ?? null,
          target.questionId ?? null,
          target.capaId ?? null,
          file.originalName,
          storedName,
          file.mimeType,
          file.size,
          file.sha256,
          userId,
        ]
      );
      await auditRepository.insert(
        {
          actorUserId: userId,
          action: 'EVIDENCE_UPLOADED',
          entityType: 'evidence',
          entityId: row.evidence_id,
          details: { ...target, sha256: file.sha256, size_bytes: file.size },
        },
        client
      );
      return row;
    });
  } catch (err) {
    await fileStorage.remove(storedName);
    throw err;
  }
}

async function addToAnswer(auditId, questionId, file, user) {
  const {
    rows: [a],
  } = await db.query(
    `SELECT a.auditor_id, a.status,
            EXISTS (SELECT 1 FROM audit_questions q
                     WHERE q.question_id = $2 AND q.question_set_id = a.question_set_id) AS has_question
       FROM audits a WHERE a.audit_id = $1`,
    [auditId, questionId]
  );
  if (!a) throw new HttpError(404, 'Audit not found');
  if (a.auditor_id !== user.userId)
    throw new HttpError(403, 'Only the assigned auditor adds evidence');
  if (!a.has_question) throw new HttpError(404, 'Question not found in this audit');
  if (a.status !== 'In Progress') {
    throw new HttpError(409, 'Evidence can only be added while the audit is In Progress');
  }
  return store(file, { auditId, questionId }, user.userId);
}

async function addToCapa(capaId, file, user) {
  const {
    rows: [c],
  } = await db.query(
    `SELECT ca.state, ca.owner_id, a.auditor_id
       FROM corrective_actions ca JOIN findings f USING (finding_id) JOIN audits a USING (audit_id)
      WHERE ca.capa_id = $1`,
    [capaId]
  );
  if (!c) throw new HttpError(404, 'CAPA task not found');
  if (c.owner_id !== user.userId && c.auditor_id !== user.userId) {
    throw new HttpError(403, 'Only the task owner or the auditor adds evidence');
  }
  if (c.state === 'Verified') throw new HttpError(409, 'The task is verified');
  return store(file, { capaId }, user.userId);
}

async function listForAudit(auditId, client = db) {
  const { rows } = await client.query(
    `SELECT ${PUBLIC_COLUMNS} FROM evidence_files WHERE audit_id = $1 ORDER BY uploaded_at`,
    [auditId]
  );
  return rows;
}

async function listForCapa(capaId, client = db) {
  const { rows } = await client.query(
    `SELECT ${PUBLIC_COLUMNS} FROM evidence_files WHERE capa_id = $1 ORDER BY uploaded_at`,
    [capaId]
  );
  return rows;
}

async function download(evidenceId, user) {
  const {
    rows: [e],
  } = await db.query(
    `SELECT e.stored_name, e.original_name, e.mime_type,
            COALESCE(a1.auditor_id, a2.auditor_id) AS auditor_id
       FROM evidence_files e
       LEFT JOIN audits a1 ON a1.audit_id = e.audit_id
       LEFT JOIN corrective_actions ca ON ca.capa_id = e.capa_id
       LEFT JOIN findings f ON f.finding_id = ca.finding_id
       LEFT JOIN audits a2 ON a2.audit_id = f.audit_id
      WHERE e.evidence_id = $1`,
    [evidenceId]
  );
  if (!e) throw new HttpError(404, 'Evidence not found');
  if (user.role === 'Auditor' && e.auditor_id !== user.userId) {
    throw new HttpError(403, 'This evidence belongs to another auditor’s audit');
  }
  return {
    buffer: await fileStorage.read(e.stored_name),
    fileName: e.original_name,
    mimeType: e.mime_type,
  };
}

module.exports = { addToAnswer, addToCapa, listForAudit, listForCapa, download };
