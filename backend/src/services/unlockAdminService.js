'use strict';

/**
 * Unlock request decisions (administrator side).
 *
 * Approving a request is the only way to reopen submitted scores. The
 * approval, the reopening of the rows and the audit entry are one
 * transaction: either all happen or none. The database lock only accepts the
 * reopening because this transaction identifies the approved request
 * (app.unlock_request_id); a request can be used exactly once.
 * After approval the jury member edits the scores as a draft and submits
 * again; stale calculated results of the project are discarded.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const { COLUMNS } = require('../repositories/unlockRepository');
const auditService = require('./auditService');
const HttpError = require('../utils/HttpError');

async function list({ status } = {}) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, p.project_name, j.name AS jury_name, s.name AS student_name
       FROM unlock_requests r
       JOIN projects p ON p.project_id = r.project_id
       JOIN users j    ON j.user_id = r.jury_id
       JOIN users s    ON s.user_id = r.student_id
      WHERE ($1::text IS NULL OR r.status = $1)
      ORDER BY (r.status = 'Pending') DESC, r.requested_at DESC, r.request_id DESC
      LIMIT 200`,
    [status || null]
  );
  return rows;
}

async function lockPending(client, requestId) {
  const { rows } = await client.query(
    `SELECT r.*, p.results_published
       FROM unlock_requests r JOIN projects p ON p.project_id = r.project_id
      WHERE r.request_id = $1
      FOR UPDATE OF r`,
    [requestId]
  );
  const request = rows[0];
  if (!request) throw new HttpError(404, 'Unlock request not found');
  if (request.status !== 'Pending') {
    throw new HttpError(409, `This request is already ${request.status.toLowerCase()}`);
  }
  return request;
}

async function approve(requestId, adminId, note = null) {
  return db.withActor(adminId, async (client) => {
    const request = await lockPending(client, requestId);
    if (request.results_published) {
      throw new HttpError(
        409,
        'Results of this project are published; scores can no longer be unlocked'
      );
    }
    const { jury_id: juryId, project_id: projectId, student_id: studentId } = request;

    await client.query(
      `UPDATE unlock_requests
          SET status = 'Approved', resolved_by = $2, resolved_at = NOW(), resolution_note = $3
        WHERE request_id = $1`,
      [requestId, adminId, note]
    );

    // Hand the approval to the database lock for this transaction only.
    await client.query("SELECT set_config('app.unlock_request_id', $1, true)", [String(requestId)]);
    const reopened = await client.query(
      `UPDATE evaluations SET is_submitted = FALSE, updated_at = NOW()
        WHERE jury_id = $1 AND project_id = $2 AND student_id = $3 AND is_submitted`,
      [juryId, projectId, studentId]
    );
    await client.query('UPDATE unlock_requests SET applied_at = NOW() WHERE request_id = $1', [
      requestId,
    ]);

    // The jury member's work on this project is open again.
    await client.query(
      `UPDATE jury_assignments SET is_completed = FALSE, completed_at = NULL
        WHERE jury_id = $1 AND project_id = $2`,
      [juryId, projectId]
    );
    await client.query(
      `UPDATE projects SET status = 'In Progress'
        WHERE project_id = $1 AND status = 'Completed'`,
      [projectId]
    );
    await client.query('DELETE FROM final_results WHERE project_id = $1', [projectId]);

    await auditRepository.insert(
      {
        actorUserId: adminId,
        action: auditService.ACTIONS.UNLOCK_APPROVED,
        entityType: 'unlock_request',
        entityId: requestId,
        projectId,
        studentId,
        details: { jury_id: juryId, note, reopened_rows: reopened.rowCount },
      },
      client
    );
    return { ...(await reload(client, requestId)), reopened_rows: reopened.rowCount };
  });
}

async function reject(requestId, adminId, note) {
  return db.withActor(adminId, async (client) => {
    const request = await lockPending(client, requestId);
    await client.query(
      `UPDATE unlock_requests
          SET status = 'Rejected', resolved_by = $2, resolved_at = NOW(), resolution_note = $3
        WHERE request_id = $1`,
      [requestId, adminId, note]
    );
    await auditRepository.insert(
      {
        actorUserId: adminId,
        action: auditService.ACTIONS.UNLOCK_REJECTED,
        entityType: 'unlock_request',
        entityId: requestId,
        projectId: request.project_id,
        studentId: request.student_id,
        details: { jury_id: request.jury_id, note },
      },
      client
    );
    return reload(client, requestId);
  });
}

async function reload(client, requestId) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM unlock_requests r WHERE r.request_id = $1`,
    [requestId]
  );
  return rows[0];
}

module.exports = { list, approve, reject };
