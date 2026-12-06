'use strict';

/**
 * Result publication.
 *
 * Final scores are calculated by the scoring service; they stay invisible to
 * students until an administrator publishes them. Publication requires a
 * stored result for every project member and is irreversible: the database
 * refuses any later change to published results.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const HttpError = require('../utils/HttpError');

async function loadProjectResults(client, projectId) {
  const { rows } = await client.query(
    `SELECT u.user_id AS student_id, u.name, u.cats_username AS username,
            fr.total_weighted_score::float AS final_score, fr.generated_at
       FROM project_members pm
       JOIN users u ON u.user_id = pm.student_id
       LEFT JOIN final_results fr
              ON fr.project_id = pm.project_id AND fr.student_id = pm.student_id
      WHERE pm.project_id = $1
      ORDER BY u.name`,
    [projectId]
  );
  return rows;
}

/** GET /api/admin/projects/:projectId/results */
async function getProjectResults(projectId) {
  const project = await db.query(
    `SELECT project_id, project_name, status, results_published, results_published_at
       FROM projects WHERE project_id = $1`,
    [projectId]
  );
  if (project.rowCount === 0) throw new HttpError(404, 'Project not found');
  return { ...project.rows[0], results: await loadProjectResults(db, projectId) };
}

/** POST /api/admin/projects/:projectId/results/publish */
async function publishResults(projectId, actorUserId) {
  return db.withActor(actorUserId, async (client) => {
    const { rows } = await client.query(
      'SELECT project_id, results_published FROM projects WHERE project_id = $1 FOR UPDATE',
      [projectId]
    );
    if (rows.length === 0) throw new HttpError(404, 'Project not found');
    if (rows[0].results_published) throw new HttpError(409, 'Results are already published');

    const results = await loadProjectResults(client, projectId);
    if (results.length === 0 || results.some((r) => r.final_score === null)) {
      throw new HttpError(409, 'Calculate the results of every project member before publishing');
    }

    await client.query(
      `UPDATE projects
          SET results_published = TRUE, results_published_at = NOW(), results_published_by = $2
        WHERE project_id = $1`,
      [projectId, actorUserId]
    );
    await auditRepository.insert(
      {
        actorUserId,
        action: 'RESULTS_PUBLISHED',
        entityType: 'project',
        entityId: projectId,
        projectId,
        newValue: results.map((r) => ({ student_id: r.student_id, final_score: r.final_score })),
      },
      client
    );
    return getProjectResultsWith(client, projectId);
  });
}

async function getProjectResultsWith(client, projectId) {
  const project = await client.query(
    `SELECT project_id, project_name, status, results_published, results_published_at
       FROM projects WHERE project_id = $1`,
    [projectId]
  );
  return { ...project.rows[0], results: await loadProjectResults(client, projectId) };
}

/**
 * GET /api/student/results - the projects of the signed-in student. The final
 * score is included only when the project's results are published.
 */
async function getStudentResults(studentId) {
  const { rows } = await db.query(
    `SELECT p.project_id, p.project_name, p.exam_datetime, p.status,
            p.results_published, p.results_published_at,
            CASE WHEN p.results_published THEN fr.total_weighted_score::float END AS final_score
       FROM project_members pm
       JOIN projects p ON p.project_id = pm.project_id
       LEFT JOIN final_results fr
              ON fr.project_id = pm.project_id AND fr.student_id = pm.student_id
      WHERE pm.student_id = $1
      ORDER BY p.exam_datetime NULLS LAST, p.project_id`,
    [studentId]
  );
  return rows;
}

module.exports = { getProjectResults, publishResults, getStudentResults };
