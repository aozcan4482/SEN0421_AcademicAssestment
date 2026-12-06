'use strict';

/**
 * Data access for unlock requests. Functions taking a `client` run inside the
 * caller's transaction (db.withActor), so audit entries and the request
 * change are committed together.
 */
const db = require('../db/pool');

const COLUMNS = `r.request_id, r.jury_id, r.project_id, r.student_id, r.reason, r.status,
                 r.requested_at, r.resolved_by, r.resolved_at, r.resolution_note, r.applied_at`;

async function hasSubmittedScores(client, juryId, projectId, studentId) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM evaluations
      WHERE jury_id = $1 AND project_id = $2 AND student_id = $3 AND is_submitted
      LIMIT 1`,
    [juryId, projectId, studentId]
  );
  return rowCount > 0;
}

async function hasPending(client, juryId, projectId, studentId) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM unlock_requests
      WHERE jury_id = $1 AND project_id = $2 AND student_id = $3 AND status = 'Pending'`,
    [juryId, projectId, studentId]
  );
  return rowCount > 0;
}

async function create(client, { juryId, projectId, studentId, reason }) {
  const { rows } = await client.query(
    `INSERT INTO unlock_requests (jury_id, project_id, student_id, reason)
     VALUES ($1, $2, $3, $4)
     RETURNING request_id, jury_id, project_id, student_id, reason, status, requested_at`,
    [juryId, projectId, studentId, reason]
  );
  return rows[0];
}

/** Requests of one jury member, newest first, with project and student names. */
async function listByJury(juryId) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, p.project_name, s.name AS student_name
       FROM unlock_requests r
       JOIN projects p ON p.project_id = r.project_id
       JOIN users s    ON s.user_id = r.student_id
      WHERE r.jury_id = $1
      ORDER BY r.requested_at DESC, r.request_id DESC`,
    [juryId]
  );
  return rows;
}

/** Latest request per student for one jury member and project. */
async function latestForJuryProject(juryId, projectId) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (r.student_id) ${COLUMNS}
       FROM unlock_requests r
      WHERE r.jury_id = $1 AND r.project_id = $2
      ORDER BY r.student_id, r.requested_at DESC, r.request_id DESC`,
    [juryId, projectId]
  );
  return rows;
}

module.exports = {
  COLUMNS,
  hasSubmittedScores,
  hasPending,
  create,
  listByJury,
  latestForJuryProject,
};
