'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');

const app = createApp();
let s;
const tokens = {};
const created = { users: [], projects: [] };

async function tokenFor(user, password) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username: user.username, password });
  return res.body.token;
}
const auth = () => ({ Authorization: `Bearer ${tokens.admin}` });

beforeAll(async () => {
  s = await createScenario();
  tokens.admin = await tokenFor(s.users.admin, s.passwords.admin);
  tokens.jury1 = await tokenFor(s.users.jury1, s.passwords.cats);
});
afterAll(async () => {
  if (created.projects.length) {
    await pool.query('DELETE FROM projects WHERE project_id = ANY($1::int[])', [created.projects]);
  }
  if (created.users.length) {
    await pool.query('DELETE FROM users WHERE user_id = ANY($1::int[])', [created.users]);
  }
  await s.cleanup();
  await pool.end();
});

describe('user administration', () => {
  let userId;

  test('only administrators can manage users', async () => {
    const res = await request(app)
      .get('/api/admin/users')
      .set({ Authorization: `Bearer ${tokens.jury1}` });
    expect(res.status).toBe(403);
  });

  test('creates a jury account without any password', async () => {
    const res = await request(app)
      .post('/api/admin/users')
      .set(auth())
      .send({ cats_username: `${s.tag}.newjury`, name: 'New Jury', role: 'Jury' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ role: 'Jury', is_active: true });
    expect(res.body).not.toHaveProperty('password_hash');
    userId = res.body.user_id;
    created.users.push(userId);
  });

  test('refuses a duplicate username', async () => {
    const res = await request(app)
      .post('/api/admin/users')
      .set(auth())
      .send({ cats_username: `${s.tag}.newjury`, name: 'Again', role: 'Jury' });
    expect(res.status).toBe(409);
  });

  test('refuses an unknown role and unexpected fields', async () => {
    const res = await request(app)
      .post('/api/admin/users')
      .set(auth())
      .send({ cats_username: `${s.tag}.x`, name: 'X', role: 'Root', password_hash: 'x' });
    expect(res.status).toBe(400);
  });

  test('lists and filters users', async () => {
    const res = await request(app).get(`/api/admin/users?role=Jury&q=${s.tag}`).set(auth());
    expect(res.status).toBe(200);
    expect(res.body.every((u) => u.role === 'Jury')).toBe(true);
    expect(res.body.some((u) => u.user_id === userId)).toBe(true);
  });

  test('a deactivated account can no longer sign in', async () => {
    const res = await request(app)
      .patch(`/api/admin/users/${userId}`)
      .set(auth())
      .send({ is_active: false });
    expect(res.status).toBe(200);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: `${s.tag}.newjury`, password: s.passwords.cats });
    expect(login.status).toBe(403);
  });

  test('an administrator cannot deactivate their own account', async () => {
    const res = await request(app)
      .patch(`/api/admin/users/${s.users.admin.id}`)
      .set(auth())
      .send({ is_active: false });
    expect(res.status).toBe(409);
  });

  test('the role of a user who is in a project cannot change', async () => {
    const res = await request(app)
      .patch(`/api/admin/users/${s.users.student1.id}`)
      .set(auth())
      .send({ role: 'Jury' });
    expect(res.status).toBe(409);
  });
});

describe('project administration', () => {
  let projectId;

  test('creates a project', async () => {
    const res = await request(app)
      .post('/api/admin/projects')
      .set(auth())
      .send({
        project_name: `Managed ${s.tag}`,
        advisor_id: s.users.jury1.id,
        exam_datetime: '2027-01-20T10:00',
      });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'Pending', members: [], juries: [] });
    projectId = res.body.project_id;
    created.projects.push(projectId);
  });

  test('refuses a student as advisor', async () => {
    const res = await request(app)
      .post('/api/admin/projects')
      .set(auth())
      .send({ project_name: 'Bad advisor', advisor_id: s.users.student1.id });
    expect(res.status).toBe(400);
  });

  test('assigns members and jury members, only with the right roles', async () => {
    const bad = await request(app)
      .put(`/api/admin/projects/${projectId}/members`)
      .set(auth())
      .send({ student_ids: [s.users.jury2.id] });
    expect(bad.status).toBe(400);

    const members = await request(app)
      .put(`/api/admin/projects/${projectId}/members`)
      .set(auth())
      .send({ student_ids: [s.users.student1.id, s.users.otherStudent.id] });
    expect(members.status).toBe(200);
    expect(members.body.members).toHaveLength(2);

    const juries = await request(app)
      .put(`/api/admin/projects/${projectId}/juries`)
      .set(auth())
      .send({ jury_ids: [s.users.jury1.id] });
    expect(juries.status).toBe(200);
    expect(juries.body.juries).toHaveLength(1);
  });

  test('a jury member who entered scores cannot be removed, nor the project deleted', async () => {
    const score = await request(app)
      .put(`/api/jury/projects/${projectId}/students/${s.users.student1.id}/evaluation`)
      .set({ Authorization: `Bearer ${tokens.jury1}` })
      .send({ scores: [{ criteria_id: s.criteriaIds[0], score: 50 }] });
    expect(score.status).toBe(200);

    const remove = await request(app)
      .put(`/api/admin/projects/${projectId}/juries`)
      .set(auth())
      .send({ jury_ids: [] });
    expect(remove.status).toBe(409);
    const del = await request(app).delete(`/api/admin/projects/${projectId}`).set(auth());
    expect(del.status).toBe(409);
  });

  test('lists projects with counts', async () => {
    const res = await request(app).get('/api/admin/projects').set(auth());
    expect(res.body.find((p) => p.project_id === projectId)).toMatchObject({
      member_count: 2,
      jury_count: 1,
      status: 'In Progress',
    });
  });

  test('updates project details and audits the change', async () => {
    const res = await request(app)
      .patch(`/api/admin/projects/${projectId}`)
      .set(auth())
      .send({ description: 'Updated description' });
    expect(res.status).toBe(200);
    expect(res.body.description).toBe('Updated description');
    const { rows } = await pool.query(
      `SELECT action FROM audit_log WHERE project_id = $1 AND action LIKE 'PROJECT_%'`,
      [projectId]
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['PROJECT_CREATED', 'PROJECT_UPDATED'])
    );
  });

  test('an empty project can be deleted', async () => {
    const res = await request(app)
      .post('/api/admin/projects')
      .set(auth())
      .send({ project_name: `Throwaway ${s.tag}` });
    const del = await request(app).delete(`/api/admin/projects/${res.body.project_id}`).set(auth());
    expect(del.status).toBe(204);
  });
});

describe('PDF report', () => {
  test('returns a PDF and records the generation', async () => {
    const res = await request(app)
      .get(`/api/admin/projects/${s.projectId}/report.pdf`)
      .set(auth())
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'REPORT_GENERATED' AND project_id = $1`,
      [s.projectId]
    );
    expect(rows[0].n).toBe(1);
  });

  test('unknown project gives 404', async () => {
    const res = await request(app).get('/api/admin/projects/999999/report.pdf').set(auth());
    expect(res.status).toBe(404);
  });
});
