'use strict';

const service = require('../services/findingService');
const auditExecution = require('../services/auditExecutionService');

module.exports = {
  // Goes through the audit so the same visibility rules apply.
  listForAudit: async (req, res) =>
    res.json((await auditExecution.get(req.params.auditId, req.user)).findings),
  updateFinding: async (req, res) =>
    res.json(await service.updateFinding(req.params.findingId, req.body, req.user)),
  closeAudit: async (req, res) => {
    await service.closeAudit(req.params.auditId, req.user);
    res.status(204).end();
  },
  listCapa: async (req, res) => res.json(await service.listCapa(req.user, req.validQuery)),
  getCapa: async (req, res) => res.json(await service.getCapa(req.params.capaId, req.user)),
  updateCapa: async (req, res) =>
    res.json(await service.updateCapa(req.params.capaId, req.body, req.user)),
  addProgress: async (req, res) =>
    res.json(await service.addProgress(req.params.capaId, req.body, req.user)),
  verify: async (req, res) =>
    res.json(await service.verify(req.params.capaId, req.body.note, req.user)),
  reopen: async (req, res) =>
    res.json(await service.reopen(req.params.capaId, req.body.note, req.user)),
};
