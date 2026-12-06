'use strict';

/**
 * Jury member routes. Every route requires the Jury role; routes for a
 * specific project also require that the jury member is assigned to it.
 * Input is validated before it reaches the business logic.
 */
const express = require('express');
const juryController = require('../controllers/juryController');
const authenticate = require('../middleware/authenticate');
const { requireRole, requireJuryAssignment } = require('../middleware/authorize');
const { validateRequest, idParams } = require('../middleware/validate');

const router = express.Router();

const scoresBody = {
  scores: {
    type: 'array',
    required: true,
    minItems: 1,
    maxItems: 50,
    items: {
      type: 'object',
      fields: {
        criteria_id: { type: 'id', required: true },
        score: { type: 'integer', required: true, min: 0, max: 100 },
        comment: { type: 'string', max: 1000, nullable: true },
      },
    },
  },
  submit: { type: 'boolean' },
};

router.use(authenticate, requireRole('Jury'));

router.get('/projects', juryController.listProjects);
router.get(
  '/projects/:projectId',
  idParams('projectId'),
  requireJuryAssignment(),
  juryController.getProject
);
router.put(
  '/projects/:projectId/students/:studentId/evaluation',
  validateRequest({
    params: {
      projectId: { type: 'id', required: true },
      studentId: { type: 'id', required: true },
    },
    body: scoresBody,
  }),
  requireJuryAssignment(),
  juryController.saveEvaluation
);
router.post(
  '/projects/:projectId/students/:studentId/unlock-requests',
  validateRequest({
    params: {
      projectId: { type: 'id', required: true },
      studentId: { type: 'id', required: true },
    },
    body: { reason: { type: 'string', required: true, min: 10, max: 1000 } },
  }),
  requireJuryAssignment(),
  juryController.requestUnlock
);
router.get('/unlock-requests', juryController.listUnlockRequests);

module.exports = router;
