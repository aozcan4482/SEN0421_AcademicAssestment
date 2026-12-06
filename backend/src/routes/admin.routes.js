'use strict';

/** Administrator-only routes. Every route here requires the Admin role. */
const express = require('express');
const auditController = require('../controllers/auditController');
const resultsController = require('../controllers/resultsController');
const unlockAdminController = require('../controllers/unlockAdminController');
const admin = require('../controllers/adminManagementController');
const { ROLES } = require('../config/roles');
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

// --- Users -------------------------------------------------------------------
const userFields = {
  name: { type: 'string', min: 2, max: 100 },
  email: { type: 'email', max: 150, nullable: true },
  role: { type: 'string', enum: ROLES },
};
router.get(
  '/users',
  validateRequest({
    query: {
      role: { type: 'string', enum: ROLES },
      q: { type: 'string', max: 100 },
      active: { type: 'boolean' },
    },
  }),
  admin.listUsers
);
router.post(
  '/users',
  validateRequest({
    body: {
      cats_username: {
        type: 'string',
        required: true,
        min: 2,
        max: 50,
        pattern: /^[A-Za-z0-9._-]+$/,
      },
      ...userFields,
      name: { ...userFields.name, required: true },
      role: { ...userFields.role, required: true },
    },
  }),
  admin.createUser
);
router.patch(
  '/users/:userId',
  validateRequest({
    params: { userId: { type: 'id', required: true } },
    body: { ...userFields, is_active: { type: 'boolean' } },
  }),
  admin.updateUser
);

// --- Projects ----------------------------------------------------------------
const DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/;
const projectFields = {
  project_name: { type: 'string', min: 3, max: 200 },
  description: { type: 'string', max: 2000, nullable: true },
  advisor_id: { type: 'id', nullable: true },
  exam_datetime: { type: 'string', pattern: DATETIME, nullable: true },
};
const idList = (field) => ({
  [field]: { type: 'array', required: true, maxItems: 50, unique: true, items: { type: 'id' } },
});

router.get('/projects', admin.listProjects);
router.post(
  '/projects',
  validateRequest({
    body: { ...projectFields, project_name: { ...projectFields.project_name, required: true } },
  }),
  admin.createProject
);
router.get('/projects/:projectId', idParams('projectId'), admin.getProject);
router.patch(
  '/projects/:projectId',
  validateRequest({ params: { projectId: { type: 'id', required: true } }, body: projectFields }),
  admin.updateProject
);
router.delete('/projects/:projectId', idParams('projectId'), admin.deleteProject);
router.put(
  '/projects/:projectId/members',
  validateRequest({
    params: { projectId: { type: 'id', required: true } },
    body: idList('student_ids'),
  }),
  admin.setMembers
);
router.put(
  '/projects/:projectId/juries',
  validateRequest({
    params: { projectId: { type: 'id', required: true } },
    body: idList('jury_ids'),
  }),
  admin.setJuries
);
router.get('/projects/:projectId/report.pdf', idParams('projectId'), admin.projectReport);

module.exports = router;
