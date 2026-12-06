'use strict';

/**
 * Unlock requests (jury side).
 *
 * Submitted scores are locked by the database (Submit-and-Lock). A jury
 * member who needs to correct them asks for an unlock, giving a reason; an
 * administrator decides. Requests are refused once the project's results
 * have been published, because published results are final.
 */
const db = require('../db/pool');
const unlockRepository = require('../repositories/unlockRepository');
const auditRepository = require('../repositories/auditRepository');
const auditService = require('./auditService');
const HttpError = require('../utils/HttpError');

const REASON_MIN = 10;
const REASON_MAX = 1000;

function readReason(body) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    throw new HttpError(400, `reason must be between ${REASON_MIN} and ${REASON_MAX} characters`);
  }
  return reason;
}

async function requestUnlock(juryId, projectId, studentId, body) {
  if (!Number.isInteger(studentId) || studentId <= 0) {
    throw new HttpError(400, 'Invalid student id');
  }
  const reason = readReason(body);

  return db.withActor(juryId, async (client) => {
    const project = await client.query(
      'SELECT results_published FROM projects WHERE project_id = $1',
      [projectId]
    );
    if (project.rows[0]?.results_published) {
      throw new HttpError(
        409,
        'Results of this project are published; scores can no longer be unlocked'
      );
    }
    if (!(await unlockRepository.hasSubmittedScores(client, juryId, projectId, studentId))) {
      throw new HttpError(409, 'Only submitted scores can be unlocked');
    }
    if (await unlockRepository.hasPending(client, juryId, projectId, studentId)) {
      throw new HttpError(409, 'An unlock request for this student is already pending');
    }

    const request = await unlockRepository.create(client, { juryId, projectId, studentId, reason });
    await auditRepository.insert(
      {
        actorUserId: juryId,
        action: auditService.ACTIONS.UNLOCK_REQUESTED,
        entityType: 'unlock_request',
        entityId: request.request_id,
        projectId,
        studentId,
        details: { reason },
      },
      client
    );
    return request;
  });
}

function listForJury(juryId) {
  return unlockRepository.listByJury(juryId);
}

module.exports = { requestUnlock, listForJury, readReason };
