'use strict';

/**
 * Dynamic audit module: regulations and audit question sets (WP-14).
 * Available to administrators and auditors.
 */
const express = require('express');
const controller = require('../controllers/regulationAuditController');
const { CHECK_TYPES } = require('../services/audit/checkCatalog');
const authenticate = require('../middleware/authenticate');
const { requireRole } = require('../middleware/authorize');
const { validateRequest, idParams } = require('../middleware/validate');
const { secureUpload } = require('../middleware/upload');

const router = express.Router();

router.use(authenticate, requireRole('Admin', 'Auditor'));

router.get('/check-types', controller.checkTypes);

// --- Regulations -------------------------------------------------------------
router.post(
  '/regulations',
  secureUpload({ field: 'file' }),
  validateRequest({
    body: {
      title: { type: 'string', required: true, min: 3, max: 200 },
      version: { type: 'string', required: true, min: 1, max: 50 },
      effective_date: { type: 'date' },
    },
  }),
  controller.uploadRegulation
);
router.get('/regulations', controller.listRegulations);
router.get('/regulations/:regulationId', idParams('regulationId'), controller.getRegulation);
router.get(
  '/regulations/:regulationId/file',
  idParams('regulationId'),
  controller.downloadRegulation
);
router.post(
  '/regulations/:regulationId/question-sets',
  idParams('regulationId'),
  controller.generateQuestionSet
);

// --- Question sets -----------------------------------------------------------
router.get(
  '/question-sets',
  validateRequest({ query: { status: { type: 'string', enum: ['Draft', 'Approved'] } } }),
  require('../controllers/auditExecutionController').questionSets
);
// Union of all catalogue parameters; the service checks which apply to a type.
const parameterFields = {};
for (const def of Object.values(CHECK_TYPES)) {
  for (const [name, rule] of Object.entries(def.parameters)) {
    parameterFields[name] = { type: 'integer', min: rule.min, max: rule.max };
  }
}
const questionFields = {
  clause_id: { type: 'id' },
  section: { type: 'string', min: 1, max: 200 },
  text: { type: 'string', min: 10, max: 1000 },
  mode: { type: 'string', enum: ['auto', 'manual'] },
  check_type: { type: 'string', enum: Object.keys(CHECK_TYPES), nullable: true },
  parameters: { type: 'object', fields: parameterFields },
};
const required = (fields, names) =>
  Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, names.includes(k) ? { ...v, required: true } : v])
  );
const questionParams = {
  setId: { type: 'id', required: true },
  questionId: { type: 'id', required: true },
};

router.get('/question-sets/:setId', idParams('setId'), controller.getQuestionSet);
router.post(
  '/question-sets/:setId/questions',
  validateRequest({
    params: { setId: { type: 'id', required: true } },
    body: required(questionFields, ['clause_id', 'section', 'text', 'mode']),
  }),
  controller.addQuestion
);
router.patch(
  '/question-sets/:setId/questions/:questionId',
  validateRequest({ params: questionParams, body: questionFields }),
  controller.updateQuestion
);
router.delete(
  '/question-sets/:setId/questions/:questionId',
  validateRequest({ params: questionParams }),
  controller.deleteQuestion
);
router.post('/question-sets/:setId/approve', idParams('setId'), controller.approveQuestionSet);

module.exports = router;
