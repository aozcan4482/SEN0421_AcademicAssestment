'use strict';

/**
 * Regulation documents (AUD-FR-01, AUD-FR-02).
 *
 * An upload is read, split into clauses and only then stored, so a file
 * that cannot be analysed is never kept. The original file is stored under
 * a random name outside the served folders (see fileStorage) and can be
 * downloaded again only through an authorised route. Each title + version
 * pair is unique, so earlier versions of a regulation remain available.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const fileStorage = require('./fileStorage');
const { extractText } = require('./audit/textExtractor');
const { parseClauses } = require('./audit/clauseParser');
const HttpError = require('../utils/HttpError');

const COLUMNS = `r.regulation_id, r.title, r.version, r.effective_date, r.original_name,
                 r.mime_type, r.size_bytes, r.sha256, r.uploaded_by, r.uploaded_at`;

async function upload(file, meta, userId) {
  const text = await extractText(file.buffer, file.extension);
  const clauses = parseClauses(text);
  if (clauses.length === 0) {
    throw new HttpError(422, 'No clauses could be found in the document.');
  }

  const storedName = await fileStorage.save(file.buffer, file.extension);
  try {
    return await db.withActor(userId, async (client) => {
      const {
        rows: [regulation],
      } = await client.query(
        `INSERT INTO regulations (title, version, effective_date, original_name, stored_name,
                                  mime_type, size_bytes, sha256, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING regulation_id, title, version, effective_date, original_name,
                   mime_type, size_bytes, sha256, uploaded_by, uploaded_at`,
        [
          meta.title,
          meta.version,
          meta.effective_date ?? null,
          file.originalName,
          storedName,
          file.mimeType,
          file.size,
          file.sha256,
          userId,
        ]
      );
      await client.query(
        `INSERT INTO regulation_clauses (regulation_id, position, clause_no, heading, text)
         SELECT $1, * FROM UNNEST($2::int[], $3::text[], $4::text[], $5::text[])`,
        [
          regulation.regulation_id,
          clauses.map((c) => c.position),
          clauses.map((c) => c.clause_no),
          clauses.map((c) => c.heading),
          clauses.map((c) => c.text),
        ]
      );
      await auditRepository.insert(
        {
          actorUserId: userId,
          action: 'REGULATION_UPLOADED',
          entityType: 'regulation',
          entityId: regulation.regulation_id,
          newValue: { title: meta.title, version: meta.version, sha256: file.sha256 },
          details: { clause_count: clauses.length, size_bytes: file.size },
        },
        client
      );
      return { ...regulation, clause_count: clauses.length };
    });
  } catch (err) {
    await fileStorage.remove(storedName);
    if (err.code === '23505') {
      throw new HttpError(409, 'This version of the regulation has already been uploaded');
    }
    throw err;
  }
}

async function list() {
  const { rows } = await db.query(
    `SELECT ${COLUMNS},
            (SELECT COUNT(*)::int FROM regulation_clauses c WHERE c.regulation_id = r.regulation_id) AS clause_count,
            (SELECT COUNT(*)::int FROM question_sets s WHERE s.regulation_id = r.regulation_id) AS question_set_count,
            EXISTS (SELECT 1 FROM question_sets s
                     WHERE s.regulation_id = r.regulation_id AND s.status = 'Approved') AS has_approved_set
       FROM regulations r
      ORDER BY r.title, r.uploaded_at DESC`
  );
  return rows;
}

async function findOrFail(regulationId, client = db) {
  const {
    rows: [regulation],
  } = await client.query(
    `SELECT ${COLUMNS}, r.stored_name FROM regulations r WHERE r.regulation_id = $1`,
    [regulationId]
  );
  if (!regulation) throw new HttpError(404, 'Regulation not found');
  return regulation;
}

async function clausesOf(regulationId, client = db) {
  const { rows } = await client.query(
    `SELECT clause_id, position, clause_no, heading, text
       FROM regulation_clauses WHERE regulation_id = $1 ORDER BY position`,
    [regulationId]
  );
  return rows;
}

async function get(regulationId) {
  const regulation = await findOrFail(regulationId);
  delete regulation.stored_name; // internal file name is never exposed
  const clauses = await clausesOf(regulationId);
  const { rows: questionSets } = await db.query(
    `SELECT s.question_set_id, s.status, s.ai_provider, s.ai_model, s.prompt_version,
            s.generated_by, s.generated_at, s.approved_by, s.approved_at,
            (SELECT COUNT(*)::int FROM audit_questions q WHERE q.question_set_id = s.question_set_id) AS question_count
       FROM question_sets s WHERE s.regulation_id = $1 ORDER BY s.generated_at DESC`,
    [regulationId]
  );
  return { regulation, clauses, question_sets: questionSets };
}

async function readFile(regulationId) {
  const regulation = await findOrFail(regulationId);
  const buffer = await fileStorage.read(regulation.stored_name);
  return { buffer, fileName: regulation.original_name, mimeType: regulation.mime_type };
}

module.exports = { upload, list, get, readFile, findOrFail, clausesOf };
