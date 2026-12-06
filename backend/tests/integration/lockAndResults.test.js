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

const submit = (token, studentId, base) =>
  request(app)
    .put(`/api/jury/projects/${s.projectId}/students/${studentId}/evaluation`)
    .set(auth(token))
    .send({ scores: fullScores(s.criteriaIds, base), submit: true });

const askUnlock = (token, studentId, reason) =>
  request(app)
    .post(`/api/jury/projects/${s.projectId}/students/${studentId}/unlock-requests`)
    .set(auth(token))
    .send({ reason });

beforeAll(async () => {
  s = await createScenario();
  tokens.jury1 = await tokenFor(s.users.jury1, s.passwords.cats);
  tokens.jury2 = await tokenFor(s.users.jury2, s.passwords.cats);
  tokens.student1 = await tokenFor(s.users.student1, s.passwords.cats);
  tokens.admin = await tokenFor(s.users.admin, s.passwords.admin);
});
afterAll(async () => {
  await s.cleanup();
  await pool.end();
});

describe('Submit-and-Lock in the database', () => {
  test('scores are submitted', async () => {
    expect((await submit(tokens.jury1, s.users.student1.id, 70)).status).toBe(200);
  });

  test('a submitted score cannot be changed directly in the database', async () => {
    await expect(
      pool.query('UPDATE evaluations SET score = 1 WHERE project_id = $1 AND is_submitted', [
        s.projectId,
      ])
    ).rejects.toThrow(/locked/);
  });

  test('a submitted score cannot be deleted directly', async () => {
    await expect(
      pool.query('DELETE FROM evaluations WHERE project_id = $1 AND is_submitted', [s.projectId])
    ).rejects.toThrow(/locked/);
  });

  test('an approval that does not exist does not open the lock', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.unlock_request_id', '999999', true)");
      await expect(
        client.query(
          'UPDATE evaluations SET is_submitted = FALSE WHERE project_id = $1 AND is_submitted',
          [s.projectId]
        )
      ).rejects.toThrow(/locked/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('unlock requests (jury)', () => {
  test('a reason of at least 10 characters is required', async () => {
    expect((await askUnlock(tokens.jury1, s.users.student1.id, 'too short')).status).toBe(400);
  });

  test('only submitted scores can be unlocked', async () => {
    const res = await askUnlock(
      tokens.jury1,
      s.users.student2.id,
      'Nothing submitted for this one'
    );
    expect(res.status).toBe(409);
  });

  test('a request is created and audited', async () => {
    const res = await askUnlock(tokens.jury1, s.users.student1.id, 'Wrong score entered for Demo');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'Pending', student_id: s.users.student1.id });

    const { rows } = await pool.query(
      `SELECT actor_user_id FROM audit_log
        WHERE action = 'UNLOCK_REQUESTED' AND entity_id = $1`,
      [res.body.request_id]
    );
    expect(rows).toEqual([{ actor_user_id: s.users.jury1.id }]);
  });

  test('a second pending request for the same student is refused', async () => {
    const res = await askUnlock(tokens.jury1, s.users.student1.id, 'Asking again for the same one');
    expect(res.status).toBe(409);
  });

  test('the project detail shows the pending request', async () => {
    const res = await request(app).get(`/api/jury/projects/${s.projectId}`).set(auth(tokens.jury1));
    const st = res.body.students.find((x) => x.student_id === s.users.student1.id);
    expect(st.unlock_request).toMatchObject({ status: 'Pending' });
  });

  test('the jury member lists their own requests', async () => {
    const mine = await request(app).get('/api/jury/unlock-requests').set(auth(tokens.jury1));
    expect(mine.body.some((r) => r.project_id === s.projectId)).toBe(true);
    const other = await request(app).get('/api/jury/unlock-requests').set(auth(tokens.jury2));
    expect(other.body.some((r) => r.project_id === s.projectId)).toBe(false);
  });
});

describe('result publication', () => {
  test('publishing before calculation is refused', async () => {
    const res = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results/publish`)
      .set(auth(tokens.admin));
    expect(res.status).toBe(409);
  });

  test('students do not see scores before publication', async () => {
    await submit(tokens.jury1, s.users.student2.id, 60);
    await submit(tokens.jury2, s.users.student1.id, 80);
    await submit(tokens.jury2, s.users.student2.id, 80);
    const calc = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results`)
      .set(auth(tokens.admin));
    expect(calc.status).toBe(200);

    const res = await request(app).get('/api/student/results').set(auth(tokens.student1));
    expect(res.status).toBe(200);
    const mine = res.body.find((p) => p.project_id === s.projectId);
    expect(mine).toMatchObject({ results_published: false, final_score: null });
  });

  test('the administrator sees stored results', async () => {
    const res = await request(app)
      .get(`/api/admin/projects/${s.projectId}/results`)
      .set(auth(tokens.admin));
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(2);
    expect(res.body.results.every((r) => r.final_score > 0)).toBe(true);
  });

  test('publication makes results visible and final', async () => {
    const pub = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results/publish`)
      .set(auth(tokens.admin));
    expect(pub.status).toBe(200);
    expect(pub.body.results_published).toBe(true);

    const res = await request(app).get('/api/student/results').set(auth(tokens.student1));
    const mine = res.body.find((p) => p.project_id === s.projectId);
    expect(mine.final_score).toBeGreaterThan(0);

    const again = await request(app)
      .post(`/api/admin/projects/${s.projectId}/results`)
      .set(auth(tokens.admin));
    expect(again.status).toBe(409);
    await expect(
      pool.query('UPDATE final_results SET total_weighted_score = 1 WHERE project_id = $1', [
        s.projectId,
      ])
    ).rejects.toThrow(/published/);
  });

  test('no unlock can be requested after publication', async () => {
    const res = await askUnlock(tokens.jury2, s.users.student1.id, 'Too late to change this one');
    expect(res.status).toBe(409);
  });

  test('a jury member cannot read student results', async () => {
    const res = await request(app).get('/api/student/results').set(auth(tokens.jury1));
    expect(res.status).toBe(403);
  });

  test('the audit chain is still intact', async () => {
    const { rows } = await pool.query('SELECT verify_audit_chain() AS broken');
    expect(rows[0].broken).toBeNull();
  });
});
