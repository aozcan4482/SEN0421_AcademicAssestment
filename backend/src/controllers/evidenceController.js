'use strict';

const evidenceService = require('../services/evidenceService');
const auditReportService = require('../services/auditReportService');
const { sendDownload } = require('../utils/download');

module.exports = {
  addToAnswer: async (req, res) =>
    res
      .status(201)
      .json(
        await evidenceService.addToAnswer(
          req.params.auditId,
          req.params.questionId,
          req.uploadedFile,
          req.user
        )
      ),
  addToCapa: async (req, res) =>
    res
      .status(201)
      .json(await evidenceService.addToCapa(req.params.capaId, req.uploadedFile, req.user)),
  download: async (req, res) =>
    sendDownload(res, await evidenceService.download(req.params.evidenceId, req.user)),
  auditReport: async (req, res) => {
    const { pdf, fileName } = await auditReportService.generate(req.params.auditId, req.user);
    sendDownload(res, { buffer: pdf, fileName, mimeType: 'application/pdf' });
  },
};
