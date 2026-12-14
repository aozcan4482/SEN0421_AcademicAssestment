'use strict';

/**
 * Audit execution (WP-16). Administrators plan audits and see all of them;
 * auditors see and conduct the audits assigned to them.
 */
const express = require('express');
const controller = require('../controllers/auditExecutionController');
const authenticate = require('../middleware/authenticate');
const { requireRole } = require('../middleware/authorize');
const { validateRequest, idParams } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate, requireRole('Admin', 'Auditor'));

router.post(
  '/',
  requireRole('Admin'),
  validateRequest({
    body: {
      title: { type: 'string', required: true, min: 3, max: 200 },
      question_set_id: { type: 'id', required: true },
      auditor_id: { type: 'id', required: true },
      period_start: { type: 'date', required: true },
      period_end: { type: 'date', required: true },
      planned_date: { type: 'date', nullable: true },
    },
  }),
  controller.create
);
router.get('/', controller.list);
router.get('/:auditId', idParams('auditId'), controller.get);
router.post('/:auditId/start', idParams('auditId'), controller.start);
router.post('/:auditId/run-checks', idParams('auditId'), controller.runChecks);
router.put(
  '/:auditId/answers/:questionId',
  validateRequest({
    params: { auditId: { type: 'id', required: true }, questionId: { type: 'id', required: true } },
    body: {
      result: {
        type: 'string',
        required: true,
        enum: ['compliant', 'nonconforming', 'not_applicable'],
      },
      note: { type: 'string', max: 2000, nullable: true },
    },
  }),
  controller.answer
);
router.post('/:auditId/complete', idParams('auditId'), controller.complete);

module.exports = router;
