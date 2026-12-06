'use strict';

const unlockAdminService = require('../services/unlockAdminService');

/** GET /api/admin/unlock-requests?status=Pending|Approved|Rejected */
async function list(req, res) {
  res.json(await unlockAdminService.list(req.validQuery));
}

/** POST /api/admin/unlock-requests/:requestId/approve  { note? } */
async function approve(req, res) {
  res.json(
    await unlockAdminService.approve(req.params.requestId, req.user.userId, req.body.note ?? null)
  );
}

/** POST /api/admin/unlock-requests/:requestId/reject  { note } */
async function reject(req, res) {
  res.json(await unlockAdminService.reject(req.params.requestId, req.user.userId, req.body.note));
}

module.exports = { list, approve, reject };
