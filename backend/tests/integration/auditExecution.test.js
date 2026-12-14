'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');
const fx = require('../helpers/auditFixtures');

const app = createApp();
let s;
let auditor;
let otherAuditor;
let setId;
let day;
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

beforeAll(async () => {
  s = await createScenario();
  auditor = await fx.createAuditor(s);
  otherAuditor = await fx.createAuditor(s, 'auditor2');
  tokens.admin = await fx.login(app, s.users.admin.username, s.passwords.admin);
  tokens.auditor = await fx.login(app, auditor.username, s.passwords.cats);
  tokens.other = await fx.login(app, otherAuditor.username, s.passwords.cats);
  tokens.jury = await fx.login(app, s.users.jury1.username, s.passwords.cats);
  ({ setId } = await fx.approvedQuestionSet(app, s, tokens.admin));
  day = await fx.isolateProjectDate(s);
});

afterAll(async () => {
  await fx.cleanupAudits(s, [auditor.id, otherAuditor.id]);
  await s.cleanup();
  await pool.end();
});

const newAudit = (overrides = {}) =>
  request(app)
    .post('/api/audits')
    .set(as('admin'))
    .send({
      title: `Spring audit ${s.tag}`,
      question_set_id: setId,
      auditor_id: auditor.id,
      period_start: day,
      period_end: day,
      ...overrides,
    });

describe('planning an audit', () => {
  test('lists approved question sets to choose from', async () => {
    const res = await request(app).get('/api/audit/question-sets?status=Approved').set(as('admin'));
    expect(res.status).toBe(200);
    expect(res.body.map((x) => x.question_set_id)).toContain(setId);
    expect(res.body.every((x) => x.status === 'Approved')).toBe(true);
  });

  test('requires an approved set, an active auditor and a valid period', async () => {
    const { rows } = await pool.query(
      `INSERT INTO question_sets (regulation_id, ai_provider, ai_model, prompt_version)
       SELECT regulation_id, 'mock', 'm', 'qs-1.0' FROM question_sets WHERE question_set_id = $1
       RETURNING question_set_id`,
      [setId]
    );
    expect((await newAudit({ question_set_id: rows[0].question_set_id })).status).toBe(409);
    expect((await newAudit({ auditor_id: s.users.jury1.id })).status).toBe(400);
    expect((await newAudit({ period_start: '2040-02-02', period_end: '2040-01-01' })).status).toBe(
      400
    );
    await pool.query('DELETE FROM question_sets WHERE question_set_id = $1', [
      rows[0].question_set_id,
    ]);
  });

  test('only administrators create audits', async () => {
    expect((await newAudit()).status).toBe(201);
    const res = await request(app).post('/api/audits').set(as('auditor')).send({
      title: 'x',
      question_set_id: setId,
      auditor_id: auditor.id,
      period_start: day,
      period_end: day,
    });
    expect(res.status).toBe(403);
    expect((await request(app).get('/api/audits').set(as('jury'))).status).toBe(403);
  });
});

describe('conducting an audit', () => {
  let auditId;
  let detail;

  beforeAll(async () => {
    const res = await newAudit({ title: `Conducted audit ${s.tag}` });
    auditId = res.body.audit.audit_id;
  });

  test('a new audit is planned and assigned', async () => {
    const res = await request(app).get(`/api/audits/${auditId}`).set(as('admin'));
    expect(res.body.audit).toMatchObject({ status: 'Planned', auditor_id: auditor.id });
  });

  test('auditors see only their own audits', async () => {
    const mine = await request(app).get('/api/audits').set(as('auditor'));
    expect(mine.body.map((a) => a.audit_id)).toContain(auditId);
    const others = await request(app).get('/api/audits').set(as('other'));
    expect(others.body.map((a) => a.audit_id)).not.toContain(auditId);
    expect((await request(app).get(`/api/audits/${auditId}`).set(as('other'))).status).toBe(403);
  });

  test('nothing can be answered before the audit starts', async () => {
    expect(
      (await request(app).post(`/api/audits/${auditId}/run-checks`).set(as('auditor'))).status
    ).toBe(409);
  });

  test('only the assigned auditor starts it', async () => {
    expect((await request(app).post(`/api/audits/${auditId}/start`).set(as('other'))).status).toBe(
      403
    );
    expect((await request(app).post(`/api/audits/${auditId}/start`).set(as('admin'))).status).toBe(
      403
    );
    const res = await request(app).post(`/api/audits/${auditId}/start`).set(as('auditor'));
    expect(res.status).toBe(200);
    expect(res.body.audit.status).toBe('In Progress');
  });

  test('automatic checks run against the projects in scope', async () => {
    const res = await request(app).post(`/api/audits/${auditId}/run-checks`).set(as('auditor'));
    expect(res.status).toBe(200);
    detail = res.body;
    const byCheck = Object.fromEntries(
      detail.questions.filter((q) => q.mode === 'auto').map((q) => [q.check_type, q])
    );
    expect(byCheck.MIN_JURY_PER_PROJECT).toMatchObject({ result: 'compliant', source: 'auto' });
    expect(byCheck.MIN_JURY_PER_PROJECT.details).toMatchObject({ evaluated: 1, violations: [] });
    // The scenario project's advisor is also one of its jury members.
    expect(byCheck.ADVISOR_NOT_JURY.result).toBe('nonconforming');
    expect(byCheck.ADVISOR_NOT_JURY.details.violations).toEqual([
      { project_id: s.projectId, advisor_id: s.users.jury1.id },
    ]);
    // No scores yet: 2 juries x 2 students are missing all criteria.
    expect(byCheck.ALL_STUDENTS_SCORED.result).toBe('nonconforming');
    expect(byCheck.ALL_STUDENTS_SCORED.details.violations).toHaveLength(4);
    expect(byCheck.WEIGHTS_SUM_TO_ONE.result).toBe('compliant');
    expect(byCheck.SCORE_CHANGES_LOGGED.result).toBe('compliant');
    // Details identify records by id only.
    expect(JSON.stringify(detail.questions.map((q) => q.details))).not.toMatch(
      /Test Student|Test Jury/
    );
  });

  test('a period without projects gives not applicable', async () => {
    const empty = await newAudit({
      title: `Empty ${s.tag}`,
      period_start: '1990-01-01',
      period_end: '1990-01-02',
    });
    const id = empty.body.audit.audit_id;
    await request(app).post(`/api/audits/${id}/start`).set(as('auditor'));
    const res = await request(app).post(`/api/audits/${id}/run-checks`).set(as('auditor'));
    const jury = res.body.questions.find((q) => q.check_type === 'MIN_JURY_PER_PROJECT');
    expect(jury.result).toBe('not_applicable');
  });

  test('manual questions are answered by the auditor; automatic ones are not', async () => {
    const manual = detail.questions.find((q) => q.mode === 'manual');
    const auto = detail.questions.find((q) => q.mode === 'auto');
    const url = (q) => `/api/audits/${auditId}/answers/${q.question_id}`;

    expect(
      (await request(app).put(url(auto)).set(as('auditor')).send({ result: 'compliant' })).status
    ).toBe(409);
    expect(
      (await request(app).put(url(manual)).set(as('auditor')).send({ result: 'maybe' })).status
    ).toBe(400);
    expect(
      (await request(app).put(url(manual)).set(as('other')).send({ result: 'compliant' })).status
    ).toBe(403);

    const res = await request(app)
      .put(url(manual))
      .set(as('auditor'))
      .send({ result: 'compliant', note: 'Senate decision seen in the minutes.' });
    expect(res.status).toBe(200);
    expect(res.body.questions.find((q) => q.question_id === manual.question_id)).toMatchObject({
      result: 'compliant',
      source: 'manual',
      answered_by: auditor.id,
    });
  });

  test('completing stores the compliance rate', async () => {
    const res = await request(app).post(`/api/audits/${auditId}/complete`).set(as('auditor'));
    expect(res.status).toBe(200);
    const { summary } = res.body;
    expect(summary.answered).toBe(summary.total);
    const expected =
      Math.round((summary.compliant / (summary.compliant + summary.nonconforming)) * 10000) / 100;
    expect(res.body.audit).toMatchObject({ status: 'Completed', compliance_rate: expected });
  });

  test('a completed audit cannot be changed, even directly in the database', async () => {
    const manual = detail.questions.find((q) => q.mode === 'manual');
    const res = await request(app)
      .put(`/api/audits/${auditId}/answers/${manual.question_id}`)
      .set(as('auditor'))
      .send({ result: 'nonconforming' });
    expect(res.status).toBe(409);
    await expect(
      pool.query(`UPDATE audit_answers SET result = 'nonconforming' WHERE audit_id = $1`, [auditId])
    ).rejects.toThrow(/In Progress/);
  });

  test('every step is in the audit log', async () => {
    const { rows } = await pool.query(
      `SELECT action FROM audit_log WHERE entity_type = 'audit' AND entity_id = $1 ORDER BY audit_id`,
      [auditId]
    );
    expect(rows.map((r) => r.action)).toEqual([
      'AUDIT_CREATED',
      'AUDIT_STARTED',
      'AUDIT_CHECKS_RUN',
      'AUDIT_ANSWER_RECORDED',
      'AUDIT_COMPLETED',
    ]);
  });
});

describe('incomplete audits', () => {
  test('cannot be completed while questions are unanswered', async () => {
    const res = await newAudit({ title: `Incomplete ${s.tag}` });
    const id = res.body.audit.audit_id;
    await request(app).post(`/api/audits/${id}/start`).set(as('auditor'));
    await request(app).post(`/api/audits/${id}/run-checks`).set(as('auditor'));
    const done = await request(app).post(`/api/audits/${id}/complete`).set(as('auditor'));
    expect(done.status).toBe(409);
    expect(done.body.error).toMatch(/1 question\(s\) are not answered/);
  });
});

describe('deadline check', () => {
  test('jury members who did not submit after the deadline are reported', async () => {
    const offset = Math.floor(Math.random() * 3000);
    const {
      rows: [{ past }],
    } = await pool.query(
      `UPDATE projects SET exam_datetime = DATE '2001-01-01' + $2::int + TIME '10:00'
        WHERE project_id = $1 RETURNING exam_datetime::date::text AS past`,
      [s.projectId, offset]
    );
    const res = await newAudit({
      title: `Deadline ${s.tag}`,
      period_start: past,
      period_end: past,
    });
    const id = res.body.audit.audit_id;
    await request(app).post(`/api/audits/${id}/start`).set(as('auditor'));
    const run = await request(app).post(`/api/audits/${id}/run-checks`).set(as('auditor'));
    const deadline = run.body.questions.find((q) => q.check_type === 'SUBMISSION_DEADLINE');
    expect(deadline.result).toBe('nonconforming');
    expect(deadline.details.violations).toEqual(
      expect.arrayContaining([
        { project_id: s.projectId, jury_id: s.users.jury1.id, not_submitted: true },
        { project_id: s.projectId, jury_id: s.users.jury2.id, not_submitted: true },
      ])
    );
  });
});
