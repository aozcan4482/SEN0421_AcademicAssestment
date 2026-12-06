'use strict';

const scoringService = require('../services/scoringService');
const resultsService = require('../services/resultsService');
const HttpError = require('../utils/HttpError');

function projectIdFrom(req) {
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    throw new HttpError(400, 'Invalid project id');
  }
  return projectId;
}

/**
 * POST /api/admin/projects/:projectId/results
 * Calculates and stores the weighted final score of every project member.
 */
async function calculate(req, res) {
  res.json(await scoringService.calculateProjectResults(projectIdFrom(req), req.user.userId));
}

/** GET /api/admin/projects/:projectId/results */
async function show(req, res) {
  res.json(await resultsService.getProjectResults(projectIdFrom(req)));
}

/** POST /api/admin/projects/:projectId/results/publish */
async function publish(req, res) {
  res.json(await resultsService.publishResults(projectIdFrom(req), req.user.userId));
}

/** GET /api/student/results */
async function studentResults(req, res) {
  res.json(await resultsService.getStudentResults(req.user.userId));
}

module.exports = { calculate, show, publish, studentResults };
