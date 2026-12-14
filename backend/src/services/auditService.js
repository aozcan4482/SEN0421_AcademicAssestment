'use strict';

/**
 * Records security events in the immutable audit log.
 * Evaluation changes are logged by a database trigger; this service covers
 * events that happen only in the application (login, denied access).
 */
const auditRepository = require('../repositories/auditRepository');

const ACTIONS = Object.freeze({
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILURE: 'LOGIN_FAILURE',
  ACCESS_DENIED: 'ACCESS_DENIED',
  UNLOCK_REQUESTED: 'UNLOCK_REQUESTED',
  UNLOCK_APPROVED: 'UNLOCK_APPROVED',
  UNLOCK_REJECTED: 'UNLOCK_REJECTED',
  RESULTS_CALCULATED: 'RESULTS_CALCULATED',
  RESULTS_PUBLISHED: 'RESULTS_PUBLISHED',
  REGULATION_UPLOADED: 'REGULATION_UPLOADED',
  QUESTION_SET_GENERATED: 'QUESTION_SET_GENERATED',
  QUESTION_SET_UPDATED: 'QUESTION_SET_UPDATED',
  QUESTION_SET_APPROVED: 'QUESTION_SET_APPROVED',
  AUDIT_CREATED: 'AUDIT_CREATED',
  AUDIT_STARTED: 'AUDIT_STARTED',
  AUDIT_CHECKS_RUN: 'AUDIT_CHECKS_RUN',
  AUDIT_ANSWER_RECORDED: 'AUDIT_ANSWER_RECORDED',
  AUDIT_COMPLETED: 'AUDIT_COMPLETED',
  AUDIT_CLOSED: 'AUDIT_CLOSED',
  FINDING_CREATED: 'FINDING_CREATED',
  FINDING_UPDATED: 'FINDING_UPDATED',
  CAPA_CREATED: 'CAPA_CREATED',
  CAPA_UPDATED: 'CAPA_UPDATED',
  CAPA_STATE_CHANGED: 'CAPA_STATE_CHANGED',
  EVIDENCE_UPLOADED: 'EVIDENCE_UPLOADED',
  AUDIT_REPORT_GENERATED: 'AUDIT_REPORT_GENERATED',
});

/**
 * Logging must never break the request it describes: if the write fails the
 * error is reported on the server and the request continues.
 */
async function record(entry) {
  try {
    await auditRepository.insert(entry);
  } catch (err) {
    console.error('Audit log write failed:', err.message, entry.action);
  }
}

function requestContext(req) {
  return { ip: req.ip, method: req.method, path: req.originalUrl };
}

module.exports = { ACTIONS, record, requestContext };
