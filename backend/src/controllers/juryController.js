'use strict';

const evaluationService = require('../services/evaluationService');
const unlockService = require('../services/unlockService');

/** GET /api/jury/projects */
async function listProjects(req, res) {
  res.json(await evaluationService.listAssignedProjects(req.user.userId));
}

/** GET /api/jury/projects/:projectId */
async function getProject(req, res) {
  res.json(await evaluationService.getProjectForJury(req.user.userId, req.projectId));
}

/**
 * PUT /api/jury/projects/:projectId/students/:studentId/evaluation
 * Body: { scores: [{ criteria_id, score, comment? }], submit?: boolean }
 */
async function saveEvaluation(req, res) {
  const project = await evaluationService.saveStudentEvaluation(
    req.user.userId,
    req.projectId,
    Number(req.params.studentId),
    req.body
  );
  res.json(project);
}

/**
 * POST /api/jury/projects/:projectId/students/:studentId/unlock-requests
 * Body: { reason }
 */
async function requestUnlock(req, res) {
  const request = await unlockService.requestUnlock(
    req.user.userId,
    req.projectId,
    Number(req.params.studentId),
    req.body
  );
  res.status(201).json(request);
}

/** GET /api/jury/unlock-requests - the jury member's own requests. */
async function listUnlockRequests(req, res) {
  res.json(await unlockService.listForJury(req.user.userId));
}

module.exports = { listProjects, getProject, saveEvaluation, requestUnlock, listUnlockRequests };
