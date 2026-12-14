'use strict';

const service = require('../services/auditExecutionService');

module.exports = {
  create: async (req, res) => res.status(201).json(await service.create(req.body, req.user.userId)),
  list: async (req, res) => res.json(await service.list(req.user)),
  get: async (req, res) => res.json(await service.get(req.params.auditId, req.user)),
  start: async (req, res) => res.json(await service.start(req.params.auditId, req.user)),
  runChecks: async (req, res) => res.json(await service.runChecks(req.params.auditId, req.user)),
  answer: async (req, res) =>
    res.json(await service.answer(req.params.auditId, req.params.questionId, req.body, req.user)),
  complete: async (req, res) => res.json(await service.complete(req.params.auditId, req.user)),
  questionSets: async (req, res) => res.json(await service.listQuestionSets(req.validQuery)),
};
