'use strict';

/**
 * Helpers for audit tests: an Auditor account, an approved question set
 * built from the sample directive, and a scenario project moved to a date
 * no other test uses, so the audit scope contains exactly that project.
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { pool } = require('../../src/db/pool');

const SAMPLE = fs.readFileSync(path.join(__dirname, '../fixtures/sample-directive.txt'));

async function login(app, username, password) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  return res.body.token;
}

async function createAuditor(s, suffix = 'auditor') {
  const { rows } = await pool.query(
    `INSERT INTO users (cats_username, name, role) VALUES ($1, 'Test Auditor', 'Auditor')
     RETURNING user_id, cats_username`,
    [`${s.tag}.${suffix}`]
  );
  return { id: rows[0].user_id, username: rows[0].cats_username };
}

/** Uploads the sample directive, generates a set, adds a manual question and approves it. */
async function approvedQuestionSet(app, s, adminToken) {
  const auth = { Authorization: `Bearer ${adminToken}` };
  const reg = await request(app)
    .post('/api/audit/regulations')
    .set(auth)
    .field('title', `Audit Directive ${s.tag}`)
    .field('version', '1.0')
    .attach('file', SAMPLE, { filename: 'directive.txt', contentType: 'text/plain' });
  const regulationId = reg.body.regulation_id;
  const detail = await request(app).get(`/api/audit/regulations/${regulationId}`).set(auth);
  const gen = await request(app)
    .post(`/api/audit/regulations/${regulationId}/question-sets`)
    .set(auth);
  const setId = gen.body.question_set.question_set_id;
  await request(app).post(`/api/audit/question-sets/${setId}/questions`).set(auth).send({
    clause_id: detail.body.clauses[6].clause_id,
    section: 'General',
    text: 'Was the directive adopted by the Senate before it was applied?',
    mode: 'manual',
  });
  await request(app).post(`/api/audit/question-sets/${setId}/approve`).set(auth);
  return { regulationId, setId };
}

/** Moves the scenario project to a unique day and returns that day (YYYY-MM-DD). */
async function isolateProjectDate(s) {
  const offset = 3000 + Math.floor(Math.random() * 30000);
  const { rows } = await pool.query(
    `UPDATE projects SET exam_datetime = DATE '2040-01-01' + $2::int + TIME '10:00'
      WHERE project_id = $1 RETURNING exam_datetime::date::text AS day`,
    [s.projectId, offset]
  );
  return rows[0].day;
}

async function cleanupAudits(s, auditorIds) {
  await pool.query(
    `DELETE FROM audits WHERE question_set_id IN (
       SELECT question_set_id FROM question_sets s JOIN regulations r USING (regulation_id)
        WHERE r.title LIKE $1)`,
    [`%${s.tag}%`]
  );
  await pool.query('DELETE FROM regulations WHERE title LIKE $1', [`%${s.tag}%`]);
  await pool.query('DELETE FROM users WHERE user_id = ANY($1::int[])', [auditorIds]);
}

module.exports = { login, createAuditor, approvedQuestionSet, isolateProjectDate, cleanupAudits };
