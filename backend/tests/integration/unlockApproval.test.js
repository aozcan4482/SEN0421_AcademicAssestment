'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');

const app = createApp();
let s;
const tokens = {};

async function tokenFor(user, password) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username: user.username, password });
  return res.body.token;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const fullScores = (ids, base) => ids.map((id, i) => ({ criteria_id: id, score: base + i }));
const evaluate = (token, studentId, body) =>
  request(app)
    .put(`/api/jury/projects/${s.projectId}/students/${studentId}/evaluation`)
    .set(auth(token))
    .send(body);
const askUnlock = (studentId, reason) =>
  request(app)
    .post(`/api/jury/projects/${s.projectId}/students/${studentId}/unlock-requests`)
    .set(auth(tokens.jury1))
    .send({ reason });
const decide = (requestId, action, body = {}, token = tokens.admin) =>
  request(app)
    .post(`/api/admin/unlock-requests/${requestId}/${action}`)
    .set(auth(token))
    .send(body);

beforeAll(async () => {
  s = await createScenario();
  tokens.jury1 = await tokenFor(s.users.jury1, s.passwords.cats);
  tokens.jury2 = await tokenFor(s.users.jury2, s.passwords.cats);
  tokens.admin = await tokenFor(s.users.admin, s.passwords.admin);
});
afterAll(async () => {
  await s.cleanup();
  await pool.end();
});

describe('input validation', () => {
  test('unknown fields in a request body are refused', async () => {
    const res = await evaluate(tokens.jury1, s.users.student1.id, {
      scores: fullScores(s.criteriaIds, 50),
      is_submitted: true,
    });
    expect(res.status).toBe(400);
    expect(res.body.details).toContain('is_submitted is not allowed');
  });

  test('non-numeric ids in the URL are refused', async () => {
    const res = await request(app).get('/api/jury/projects/1abc').set(auth(tokens.jury1));
    expect(res.status).toBe(400);
  });

  test('login rejects unexpected fields', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'x', password: 'y', role: 'Admin' });
    expect(res.status).toBe(400);
  });
});

describe('unlock decisions', () => {
  let firstRequest;
  let secondRequest;

  test('setup: all scores submitted, results calculated', async () => {
    for (const [token, st, base] of [
      [tokens.jury1, s.users.student1.id, 70],
      [tokens.jury1, s.users.student2.id, 60],
      [tokens.jury2, s.users.student1.id, 80],
      [tokens.jury2, s.users.student2.id, 80],
    ]) {
      expect(
        (await evaluate(token, st, { scores: fullScores(s.criteriaIds, base), submit: true }))
          .status
      ).toBe(200);
    }
    const calc = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results`)
      .set(auth(tokens.admin));
    expect(calc.status).toBe(200);
  });

  test('a jury member cannot decide on requests', async () => {
    const res = await request(app).get('/api/admin/unlock-requests').set(auth(tokens.jury1));
    expect(res.status).toBe(403);
  });

  test('the administrator sees pending requests', async () => {
    firstRequest = (await askUnlock(s.users.student1.id, 'Typed 60 instead of 90 for Report')).body;
    const res = await request(app)
      .get('/api/admin/unlock-requests?status=Pending')
      .set(auth(tokens.admin));
    expect(res.status).toBe(200);
    expect(res.body.find((r) => r.request_id === firstRequest.request_id)).toMatchObject({
      jury_name: 'Test Jury 1',
      student_name: 'Test Student 1',
    });
  });

  test('a rejection needs a note', async () => {
    expect((await decide(firstRequest.request_id, 'reject')).status).toBe(400);
  });

  test('rejection keeps the scores locked', async () => {
    const res = await decide(firstRequest.request_id, 'reject', { note: 'Score was correct' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Rejected');
    const edit = await evaluate(tokens.jury1, s.users.student1.id, {
      scores: [{ criteria_id: s.criteriaIds[0], score: 1 }],
    });
    expect(edit.status).toBe(409);
  });

  test('a decided request cannot be decided again', async () => {
    expect((await decide(firstRequest.request_id, 'approve')).status).toBe(409);
  });

  test('approval reopens the scores and resets progress', async () => {
    secondRequest = (await askUnlock(s.users.student1.id, 'Report score really was mistyped')).body;
    const res = await decide(secondRequest.request_id, 'approve', { note: 'Approved after check' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'Approved', reopened_rows: s.criteriaIds.length });
    expect(res.body.applied_at).not.toBeNull();

    const { rows } = await pool.query(
      `SELECT p.status, ja.is_completed,
              (SELECT count(*)::int FROM final_results WHERE project_id = p.project_id) AS results
         FROM projects p JOIN jury_assignments ja ON ja.project_id = p.project_id
        WHERE p.project_id = $1 AND ja.jury_id = $2`,
      [s.projectId, s.users.jury1.id]
    );
    expect(rows[0]).toEqual({ status: 'In Progress', is_completed: false, results: 0 });
  });

  test('the jury member corrects the score and submits again', async () => {
    const res = await evaluate(tokens.jury1, s.users.student1.id, {
      scores: [{ criteria_id: s.criteriaIds[2], score: 90 }],
      submit: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.students.find((x) => x.student_id === s.users.student1.id).submitted).toBe(
      true
    );
    expect(res.body.status).toBe('Completed');
  });

  test('every step is in the audit log with the right actor', async () => {
    const { rows } = await pool.query(
      `SELECT action, actor_user_id FROM audit_log
        WHERE project_id = $1 AND action IN
              ('UNLOCK_REQUESTED','UNLOCK_REJECTED','UNLOCK_APPROVED','EVALUATION_UNLOCK')
        ORDER BY audit_id`,
      [s.projectId]
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(['UNLOCK_REQUESTED', 'UNLOCK_REJECTED', 'UNLOCK_APPROVED'])
    );
    const unlocks = rows.filter((r) => r.action === 'EVALUATION_UNLOCK');
    expect(unlocks).toHaveLength(s.criteriaIds.length);
    expect(unlocks.every((r) => r.actor_user_id === s.users.admin.id)).toBe(true);
  });

  test('after publication no request can be approved', async () => {
    const third = (await askUnlock(s.users.student2.id, 'One more change before publishing')).body;
    await request(app).post(`/api/admin/projects/${s.projectId}/results`).set(auth(tokens.admin));
    // The pending request blocks nothing by itself; publication makes it unusable.
    const pub = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results/publish`)
      .set(auth(tokens.admin));
    expect(pub.status).toBe(200);
    expect((await decide(third.request_id, 'approve')).status).toBe(409);
  });

  test('the audit chain is intact', async () => {
    const { rows } = await pool.query('SELECT verify_audit_chain() AS broken');
    expect(rows[0].broken).toBeNull();
  });
});
