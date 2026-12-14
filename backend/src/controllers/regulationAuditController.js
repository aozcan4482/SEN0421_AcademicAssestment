'use strict';

const regulationService = require('../services/regulationService');
const questionSetService = require('../services/questionSetService');
const { listCheckTypes } = require('../services/audit/checkCatalog');
const { sendDownload } = require('../utils/download');

module.exports = {
  checkTypes: (req, res) => res.json(listCheckTypes()),

  uploadRegulation: async (req, res) =>
    res
      .status(201)
      .json(await regulationService.upload(req.uploadedFile, req.body, req.user.userId)),
  listRegulations: async (req, res) => res.json(await regulationService.list()),
  getRegulation: async (req, res) => res.json(await regulationService.get(req.params.regulationId)),
  downloadRegulation: async (req, res) =>
    sendDownload(res, await regulationService.readFile(req.params.regulationId)),

  generateQuestionSet: async (req, res) =>
    res
      .status(201)
      .json(await questionSetService.generate(req.params.regulationId, req.user.userId)),
  getQuestionSet: async (req, res) => res.json(await questionSetService.get(req.params.setId)),
  addQuestion: async (req, res) =>
    res
      .status(201)
      .json(await questionSetService.addQuestion(req.params.setId, req.body, req.user.userId)),
  updateQuestion: async (req, res) =>
    res.json(
      await questionSetService.updateQuestion(
        req.params.setId,
        req.params.questionId,
        req.body,
        req.user.userId
      )
    ),
  deleteQuestion: async (req, res) => {
    await questionSetService.deleteQuestion(
      req.params.setId,
      req.params.questionId,
      req.user.userId
    );
    res.status(204).end();
  },
  approveQuestionSet: async (req, res) =>
    res.json(await questionSetService.approve(req.params.setId, req.user.userId)),
};
