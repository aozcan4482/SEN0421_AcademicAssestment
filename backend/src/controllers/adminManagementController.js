'use strict';

const userAdminService = require('../services/userAdminService');
const projectAdminService = require('../services/projectAdminService');
const reportService = require('../services/reportService');

module.exports = {
  // Users
  listUsers: async (req, res) => res.json(await userAdminService.list(req.validQuery)),
  createUser: async (req, res) =>
    res.status(201).json(await userAdminService.create(req.body, req.user.userId)),
  updateUser: async (req, res) =>
    res.json(await userAdminService.update(req.params.userId, req.body, req.user.userId)),

  // Projects
  listProjects: async (req, res) => res.json(await projectAdminService.list()),
  getProject: async (req, res) => res.json(await projectAdminService.get(req.params.projectId)),
  createProject: async (req, res) =>
    res.status(201).json(await projectAdminService.create(req.body, req.user.userId)),
  updateProject: async (req, res) =>
    res.json(await projectAdminService.update(req.params.projectId, req.body, req.user.userId)),
  deleteProject: async (req, res) => {
    await projectAdminService.remove(req.params.projectId, req.user.userId);
    res.status(204).end();
  },
  setMembers: async (req, res) =>
    res.json(
      await projectAdminService.setMembers(
        req.params.projectId,
        req.body.student_ids,
        req.user.userId
      )
    ),
  setJuries: async (req, res) =>
    res.json(
      await projectAdminService.setJuries(req.params.projectId, req.body.jury_ids, req.user.userId)
    ),

  // Report
  projectReport: async (req, res) => {
    const { pdf, fileName } = await reportService.generateProjectReport(
      req.params.projectId,
      req.user.userId
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'no-store',
    });
    res.send(pdf);
  },
};
