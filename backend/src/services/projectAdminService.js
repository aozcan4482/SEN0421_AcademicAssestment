'use strict';

/**
 * Project administration: projects, team members and jury assignments.
 *
 * Rules that protect evaluation data:
 *  - A project with any evaluation cannot be deleted.
 *  - A student or jury member who already has evaluations in a project
 *    cannot be removed from it.
 *  - Nothing can change once the project's results are published.
 *  - Members must be active Student accounts; jury members and advisors
 *    must be active Jury accounts.
 * After membership or assignment changes the progress of every assignment
 * and the project status are recalculated.
 */
const db = require('../db/pool');
const auditRepository = require('../repositories/auditRepository');
const HttpError = require('../utils/HttpError');

async function list() {
  const { rows } = await db.query(
    `SELECT p.project_id, p.project_name, p.exam_datetime, p.status, p.results_published,
            adv.name AS advisor_name,
            (SELECT count(*)::int FROM project_members m WHERE m.project_id = p.project_id) AS member_count,
            (SELECT count(*)::int FROM jury_assignments j WHERE j.project_id = p.project_id) AS jury_count,
            (SELECT count(*)::int FROM jury_assignments j
              WHERE j.project_id = p.project_id AND j.is_completed) AS completed_jury_count,
            (SELECT count(*)::int FROM unlock_requests r
              WHERE r.project_id = p.project_id AND r.status = 'Pending') AS pending_unlock_count
       FROM projects p
       LEFT JOIN users adv ON adv.user_id = p.advisor_id
      ORDER BY p.exam_datetime NULLS LAST, p.project_id`
  );
  return rows;
}

async function get(projectId, client = db) {
  const {
    rows: [project],
  } = await client.query(
    `SELECT p.project_id, p.project_name, p.description, p.exam_datetime, p.status,
            p.advisor_id, adv.name AS advisor_name,
            p.results_published, p.results_published_at, p.created_at
       FROM projects p LEFT JOIN users adv ON adv.user_id = p.advisor_id
      WHERE p.project_id = $1`,
    [projectId]
  );
  if (!project) throw new HttpError(404, 'Project not found');

  const members = await client.query(
    `SELECT u.user_id AS student_id, u.name, u.cats_username AS username
       FROM project_members m JOIN users u ON u.user_id = m.student_id
      WHERE m.project_id = $1 ORDER BY u.name`,
    [projectId]
  );
  const juries = await client.query(
    `SELECT u.user_id AS jury_id, u.name, u.cats_username AS username, j.is_completed, j.completed_at
       FROM jury_assignments j JOIN users u ON u.user_id = j.jury_id
      WHERE j.project_id = $1 ORDER BY u.name`,
    [projectId]
  );
  return { ...project, members: members.rows, juries: juries.rows };
}

async function requireUsers(client, ids, role, label) {
  if (ids.length === 0) return;
  const { rows } = await client.query(
    'SELECT user_id FROM users WHERE user_id = ANY($1::int[]) AND role = $2 AND is_active',
    [ids, role]
  );
  if (rows.length !== ids.length) {
    throw new HttpError(400, `Every ${label} must be an active ${role} account`);
  }
}

async function lockProject(client, projectId) {
  const {
    rows: [project],
  } = await client.query('SELECT * FROM projects WHERE project_id = $1 FOR UPDATE', [projectId]);
  if (!project) throw new HttpError(404, 'Project not found');
  if (project.results_published) {
    throw new HttpError(409, 'Results of this project are published; it can no longer be changed');
  }
  return project;
}

/** Recomputes assignment completion and project status after structural changes. */
async function recomputeProgress(client, projectId) {
  await client.query(
    `UPDATE jury_assignments ja
        SET is_completed = c.complete,
            completed_at = CASE WHEN c.complete THEN COALESCE(ja.completed_at, NOW()) END
       FROM (
         SELECT j.jury_id,
                (SELECT count(*) FROM project_members WHERE project_id = $1) > 0
                AND (SELECT count(*) FROM project_members WHERE project_id = $1)
                    * (SELECT count(*) FROM criteria)
                  = (SELECT count(*) FROM evaluations e
                      WHERE e.project_id = $1 AND e.jury_id = j.jury_id AND e.is_submitted) AS complete
           FROM jury_assignments j WHERE j.project_id = $1
       ) c
      WHERE ja.project_id = $1 AND ja.jury_id = c.jury_id`,
    [projectId]
  );
  await client.query(
    `UPDATE projects p
        SET status = CASE
              WHEN NOT EXISTS (SELECT 1 FROM jury_assignments WHERE project_id = $1)
                THEN 'Pending'
              WHEN NOT EXISTS (SELECT 1 FROM jury_assignments WHERE project_id = $1 AND NOT is_completed)
                THEN 'Completed'
              WHEN EXISTS (SELECT 1 FROM evaluations WHERE project_id = $1)
                THEN 'In Progress'
              ELSE 'Pending'
            END
      WHERE p.project_id = $1`,
    [projectId]
  );
}

function audit(client, adminId, action, projectId, extra = {}) {
  return auditRepository.insert(
    {
      actorUserId: adminId,
      action,
      entityType: 'project',
      entityId: projectId,
      projectId,
      ...extra,
    },
    client
  );
}

async function create(data, adminId) {
  return db.withActor(adminId, async (client) => {
    if (data.advisor_id) await requireUsers(client, [data.advisor_id], 'Jury', 'advisor');
    const {
      rows: [row],
    } = await client.query(
      `INSERT INTO projects (project_name, description, advisor_id, exam_datetime)
       VALUES ($1, $2, $3, $4) RETURNING project_id`,
      [
        data.project_name,
        data.description ?? null,
        data.advisor_id ?? null,
        data.exam_datetime ?? null,
      ]
    );
    await audit(client, adminId, 'PROJECT_CREATED', row.project_id, {
      newValue: { project_name: data.project_name, advisor_id: data.advisor_id ?? null },
    });
    return get(row.project_id, client);
  });
}

async function update(projectId, changes, adminId) {
  return db.withActor(adminId, async (client) => {
    const before = await lockProject(client, projectId);
    if (changes.advisor_id) await requireUsers(client, [changes.advisor_id], 'Jury', 'advisor');
    const has = (k) => Object.prototype.hasOwnProperty.call(changes, k);
    await client.query(
      `UPDATE projects
          SET project_name = COALESCE($2, project_name),
              description = CASE WHEN $3 THEN $4 ELSE description END,
              advisor_id = CASE WHEN $5 THEN $6 ELSE advisor_id END,
              exam_datetime = CASE WHEN $7 THEN $8::timestamp ELSE exam_datetime END
        WHERE project_id = $1`,
      [
        projectId,
        changes.project_name ?? null,
        has('description'),
        changes.description ?? null,
        has('advisor_id'),
        changes.advisor_id ?? null,
        has('exam_datetime'),
        changes.exam_datetime ?? null,
      ]
    );
    const pick = (p) => ({
      project_name: p.project_name,
      description: p.description,
      advisor_id: p.advisor_id,
      exam_datetime: p.exam_datetime,
    });
    const after = await get(projectId, client);
    await audit(client, adminId, 'PROJECT_UPDATED', projectId, {
      oldValue: pick(before),
      newValue: pick(after),
    });
    return after;
  });
}

async function remove(projectId, adminId) {
  return db.withActor(adminId, async (client) => {
    const project = await lockProject(client, projectId);
    const { rowCount } = await client.query(
      'SELECT 1 FROM evaluations WHERE project_id = $1 LIMIT 1',
      [projectId]
    );
    if (rowCount > 0) throw new HttpError(409, 'A project with evaluations cannot be deleted');
    await client.query('DELETE FROM projects WHERE project_id = $1', [projectId]);
    await audit(client, adminId, 'PROJECT_DELETED', projectId, {
      oldValue: { project_name: project.project_name },
    });
  });
}

/** Replaces the set of team members. */
async function setMembers(projectId, studentIds, adminId) {
  return db.withActor(adminId, async (client) => {
    await lockProject(client, projectId);
    await requireUsers(client, studentIds, 'Student', 'member');
    const { rows: current } = await client.query(
      'SELECT student_id FROM project_members WHERE project_id = $1',
      [projectId]
    );
    const before = current.map((r) => r.student_id);
    const removed = before.filter((id) => !studentIds.includes(id));
    const added = studentIds.filter((id) => !before.includes(id));

    if (removed.length > 0) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM evaluations WHERE project_id = $1 AND student_id = ANY($2::int[]) LIMIT 1',
        [projectId, removed]
      );
      if (rowCount > 0)
        throw new HttpError(409, 'A student who already has scores cannot be removed');
      await client.query(
        'DELETE FROM project_members WHERE project_id = $1 AND student_id = ANY($2::int[])',
        [projectId, removed]
      );
    }
    for (const id of added) {
      await client.query('INSERT INTO project_members (project_id, student_id) VALUES ($1, $2)', [
        projectId,
        id,
      ]);
    }
    await recomputeProgress(client, projectId);
    await audit(client, adminId, 'PROJECT_MEMBERS_CHANGED', projectId, {
      oldValue: { student_ids: before },
      newValue: { student_ids: studentIds },
    });
    return get(projectId, client);
  });
}

/** Replaces the set of assigned jury members. */
async function setJuries(projectId, juryIds, adminId) {
  return db.withActor(adminId, async (client) => {
    await lockProject(client, projectId);
    await requireUsers(client, juryIds, 'Jury', 'jury member');
    const { rows: current } = await client.query(
      'SELECT jury_id FROM jury_assignments WHERE project_id = $1',
      [projectId]
    );
    const before = current.map((r) => r.jury_id);
    const removed = before.filter((id) => !juryIds.includes(id));
    const added = juryIds.filter((id) => !before.includes(id));

    if (removed.length > 0) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM evaluations WHERE project_id = $1 AND jury_id = ANY($2::int[]) LIMIT 1',
        [projectId, removed]
      );
      if (rowCount > 0) {
        throw new HttpError(409, 'A jury member who already entered scores cannot be removed');
      }
      await client.query(
        'DELETE FROM jury_assignments WHERE project_id = $1 AND jury_id = ANY($2::int[])',
        [projectId, removed]
      );
    }
    for (const id of added) {
      await client.query('INSERT INTO jury_assignments (jury_id, project_id) VALUES ($1, $2)', [
        id,
        projectId,
      ]);
    }
    await recomputeProgress(client, projectId);
    await audit(client, adminId, 'JURY_ASSIGNMENTS_CHANGED', projectId, {
      oldValue: { jury_ids: before },
      newValue: { jury_ids: juryIds },
    });
    return get(projectId, client);
  });
}

module.exports = { list, get, create, update, remove, setMembers, setJuries };
