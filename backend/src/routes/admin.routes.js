'use strict';

/** Administrator-only routes. Every route here requires the Admin role. */
const express = require('express');
const auditController = require('../controllers/auditController');
const resultsController = require('../controllers/resultsController');
const unlockAdminController = require('../controllers/unlockAdminController');
const authenticate = require('../middleware/authenticate');
const { requireRole } = require('../middleware/authorize');
const { validateRequest, idParams } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate, requireRole('Admin'));

router.get(
  '/audit-log',
  validateRequest({
    query: { limit: { type: 'integer', min: 1, max: 200 }, before: { type: 'id' } },
  }),
  auditController.list
);
router.get('/audit-log/verify', auditController.verify);

router.get('/projects/:projectId/results', idParams('projectId'), resultsController.show);
router.post('/projects/:projectId/results', idParams('projectId'), resultsController.calculate);
router.post(
  '/projects/:projectId/results/publish',
  idParams('projectId'),
  resultsController.publish
);

router.get(
  '/unlock-requests',
  validateRequest({
    query: { status: { type: 'string', enum: ['Pending', 'Approved', 'Rejected'] } },
  }),
  unlockAdminController.list
);
router.post(
  '/unlock-requests/:requestId/approve',
  validateRequest({
    params: { requestId: { type: 'id', required: true } },
    body: { note: { type: 'string', max: 1000 } },
  }),
  unlockAdminController.approve
);
router.post(
  '/unlock-requests/:requestId/reject',
  validateRequest({
    params: { requestId: { type: 'id', required: true } },
    body: { note: { type: 'string', required: true, min: 5, max: 1000 } },
  }),
  unlockAdminController.reject
);

module.exports = router;
