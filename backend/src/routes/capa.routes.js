'use strict';

/** Corrective and preventive action (DÖF / CAPA) tasks (WP-17). */
const express = require('express');
const controller = require('../controllers/findingController');
const authenticate = require('../middleware/authenticate');
const { requireRole } = require('../middleware/authorize');
const { validateRequest, idParams } = require('../middleware/validate');
const { secureUpload } = require('../middleware/upload');
const evidence = require('../controllers/evidenceController');

const router = express.Router();
const capaId = { capaId: { type: 'id', required: true } };
const note = (required) => ({ note: { type: 'string', required, min: 1, max: 2000 } });

router.use(authenticate, requireRole('Admin', 'Auditor'));

router.get(
  '/',
  validateRequest({
    query: {
      mine: { type: 'boolean' },
      overdue: { type: 'boolean' },
      state: { type: 'string', enum: ['Open', 'In Progress', 'Completed', 'Verified', 'Reopened'] },
    },
  }),
  controller.listCapa
);
router.get('/:capaId', idParams('capaId'), controller.getCapa);
router.patch(
  '/:capaId',
  validateRequest({
    params: capaId,
    body: {
      root_cause: { type: 'string', min: 5, max: 2000 },
      action: { type: 'string', min: 5, max: 2000 },
      owner_id: { type: 'id', nullable: true },
      due_date: { type: 'date', nullable: true },
    },
  }),
  controller.updateCapa
);
router.post(
  '/:capaId/progress',
  validateRequest({
    params: capaId,
    body: { ...note(true), state: { type: 'string', enum: ['In Progress', 'Completed'] } },
  }),
  controller.addProgress
);
router.post(
  '/:capaId/verify',
  validateRequest({ params: capaId, body: note(true) }),
  controller.verify
);
router.post(
  '/:capaId/reopen',
  validateRequest({
    params: capaId,
    body: { note: { type: 'string', required: true, min: 5, max: 2000 } },
  }),
  controller.reopen
);

router.post(
  '/:capaId/evidence',
  idParams('capaId'),
  secureUpload({ field: 'file' }),
  evidence.addToCapa
);

module.exports = router;
