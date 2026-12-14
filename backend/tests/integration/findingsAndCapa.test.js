'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');
const fx = require('../helpers/auditFixtures');

const app = createApp();
let s;
let auditor;
let auditId;
let audit;
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

beforeAll(async () => {
  s = await createScenario();
  auditor = await fx.createAuditor(s);
  tokens.admin = await fx.login(app, s.users.admin.username, s.passwords.admin);
  tokens.auditor = await fx.login(app, auditor.username, s.passwords.cats);
  const { setId } = await fx.approvedQuestionSet(app, s, tokens.admin);
  const day = await fx.isolateProjectDate(s);
  const created = await request(app)
    .post('/api/audits')
    .set(as('admin'))
    .send({
      title: `CAPA audit ${s.tag}`,
      question_set_id: setId,
      auditor_id: auditor.id,
      period_start: day,
      period_end: day,
    });
  auditId = created.body.audit.audit_id;
  await request(app).post(`/api/audits/${auditId}/start`).set(as('auditor'));
  const run = await request(app).post(`/api/audits/${auditId}/run-checks`).set(as('auditor'));
  const manual = run.body.questions.find((q) => q.mode === 'manual');
  await request(app)
    .put(`/api/audits/${auditId}/answers/${manual.question_id}`)
    .set(as('auditor'))
    .send({
      result: 'nonconforming',
      note: 'No Senate decision could be found for the directive.',
    });
});

afterAll(async () => {
  await fx.cleanupAudits(s, [auditor.id]);
  await s.cleanup();
  await pool.end();
});

describe('findings', () => {
  test('completing the audit turns every nonconforming answer into a finding with a CAPA task', async () => {
    const res = await request(app).post(`/api/audits/${auditId}/complete`).set(as('auditor'));
    expect(res.status).toBe(200);
    audit = res.body;
    const nonconforming = audit.questions.filter((q) => q.result === 'nonconforming');
    // ADVISOR_NOT_JURY, ALL_STUDENTS_SCORED and the manual question.
    expect(nonconforming).toHaveLength(3);
    expect(audit.findings).toHaveLength(3);
    for (const f of audit.findings) {
      expect(f).toMatchObject({ severity: 'minor', clause_no: expect.any(String) });
      expect(f.capa).toHaveLength(1);
      expect(f.capa[0]).toMatchObject({ state: 'Open', suggested_by: 'mock', owner_id: null });
      expect(f.capa[0].root_cause.length).toBeGreaterThan(5);
    }
    const manual = audit.findings.find((f) => f.description.startsWith('No Senate'));
    expect(manual).toBeDefined();
  });

  test('the auditor sets the severity; others cannot', async () => {
    const f = audit.findings[0];
    const ok = await request(app)
      .patch(`/api/audits/findings/${f.finding_id}`)
      .set(as('auditor'))
      .send({ severity: 'major' });
    expect(ok.status).toBe(200);
    expect(ok.body.severity).toBe('major');
    const denied = await request(app)
      .patch(`/api/audits/findings/${f.finding_id}`)
      .set(as('admin'))
      .send({ severity: 'minor' });
    expect(denied.status).toBe(403);
  });

  test('the audit cannot be closed while tasks are open', async () => {
    const res = await request(app).post(`/api/audits/${auditId}/close`).set(as('auditor'));
    expect(res.status).toBe(409);
    await expect(
      pool.query(`UPDATE audits SET status = 'Closed', closed_at = NOW() WHERE audit_id = $1`, [
        auditId,
      ])
    ).rejects.toThrow(/not verified/);
  });
});

describe('CAPA workflow', () => {
  let capa;

  beforeAll(() => {
    capa = audit.findings[0].capa[0];
  });

  test('a task cannot start without an owner and due date', async () => {
    const res = await request(app)
      .post(`/api/capa/${capa.capa_id}/progress`)
      .set(as('admin'))
      .send({ note: 'Starting', state: 'In Progress' });
    expect(res.status).toBe(403); // not the owner yet
  });

  test('the auditor edits the suggestion and assigns an administrator as owner', async () => {
    const wrongOwner = await request(app)
      .patch(`/api/capa/${capa.capa_id}`)
      .set(as('auditor'))
      .send({ owner_id: s.users.jury1.id });
    expect(wrongOwner.status).toBe(400);
    const res = await request(app).patch(`/api/capa/${capa.capa_id}`).set(as('auditor')).send({
      owner_id: s.users.admin.id,
      due_date: '2000-01-01',
      action: 'Reassign the jury so the advisor is not a member and record the decision.',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      owner_id: s.users.admin.id,
      due_date: '2000-01-01',
      overdue: true, // a past due date makes the task overdue at once
    });
  });

  test('the owner moves the task forward with notes; overdue tasks are listed', async () => {
    const url = `/api/capa/${capa.capa_id}/progress`;
    expect(
      (await request(app).post(url).set(as('admin')).send({ note: 'Done?', state: 'Completed' }))
        .status
    ).toBe(409);
    const started = await request(app)
      .post(url)
      .set(as('admin'))
      .send({ note: 'Jury change requested.', state: 'In Progress' });
    expect(started.body.state).toBe('In Progress');
    expect(started.body.overdue).toBe(true);

    const overdue = await request(app).get('/api/capa?mine=true&overdue=true').set(as('admin'));
    expect(overdue.body.map((t) => t.capa_id)).toContain(capa.capa_id);

    const note = await request(app)
      .post(url)
      .set(as('admin'))
      .send({ note: 'Waiting for the department decision.' });
    expect(note.body.state).toBe('In Progress');
    const done = await request(app)
      .post(url)
      .set(as('admin'))
      .send({ note: 'New jury assigned.', state: 'Completed' });
    expect(done.body.state).toBe('Completed');
    expect(done.body.updates.map((u) => u.state_to)).toEqual(['In Progress', null, 'Completed']);
  });

  test('only the auditor verifies or reopens', async () => {
    const denied = await request(app)
      .post(`/api/capa/${capa.capa_id}/verify`)
      .set(as('admin'))
      .send({ note: 'ok' });
    expect(denied.status).toBe(403);
    const reopened = await request(app)
      .post(`/api/capa/${capa.capa_id}/reopen`)
      .set(as('auditor'))
      .send({ note: 'The jury list still contains the advisor.' });
    expect(reopened.body.state).toBe('Reopened');
    await request(app)
      .post(`/api/capa/${capa.capa_id}/progress`)
      .set(as('admin'))
      .send({ note: 'Fixing again', state: 'In Progress' });
    await request(app)
      .post(`/api/capa/${capa.capa_id}/progress`)
      .set(as('admin'))
      .send({ note: 'Fixed', state: 'Completed' });
    const verified = await request(app)
      .post(`/api/capa/${capa.capa_id}/verify`)
      .set(as('auditor'))
      .send({ note: 'Checked in the system.' });
    expect(verified.body).toMatchObject({ state: 'Verified', verified_by: auditor.id });
  });

  test('a verified task is frozen and invalid jumps are refused by the database', async () => {
    const res = await request(app)
      .patch(`/api/capa/${capa.capa_id}`)
      .set(as('auditor'))
      .send({ action: 'Something else entirely' });
    expect(res.status).toBe(409);
    const other = audit.findings[1].capa[0];
    await expect(
      pool.query(
        `UPDATE corrective_actions SET state = 'Verified', verified_at = NOW() WHERE capa_id = $1`,
        [other.capa_id]
      )
    ).rejects.toThrow(/cannot move from Open to Verified/);
  });

  test('the audit closes once every task is verified', async () => {
    for (const f of audit.findings.slice(1)) {
      const id = f.capa[0].capa_id;
      await request(app)
        .patch(`/api/capa/${id}`)
        .set(as('auditor'))
        .send({ owner_id: s.users.admin.id, due_date: '2099-01-01' });
      await request(app)
        .post(`/api/capa/${id}/progress`)
        .set(as('admin'))
        .send({ note: 'Started', state: 'In Progress' });
      await request(app)
        .post(`/api/capa/${id}/progress`)
        .set(as('admin'))
        .send({ note: 'Done', state: 'Completed' });
      await request(app)
        .post(`/api/capa/${id}/verify`)
        .set(as('auditor'))
        .send({ note: 'Verified' });
    }
    const res = await request(app).post(`/api/audits/${auditId}/close`).set(as('auditor'));
    expect(res.status).toBe(204);
    const detail = await request(app).get(`/api/audits/${auditId}`).set(as('admin'));
    expect(detail.body.audit.status).toBe('Closed');
  });

  test('auditors see only the tasks of their audits; all steps are logged', async () => {
    const list = await request(app).get('/api/capa').set(as('auditor'));
    expect(list.body.every((t) => t.auditor_id === auditor.id)).toBe(true);
    const { rows } = await pool.query(
      `SELECT DISTINCT action FROM audit_log
        WHERE (entity_type = 'capa' AND entity_id = $1) OR (entity_type = 'audit' AND entity_id = $2)`,
      [capa.capa_id, auditId]
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['CAPA_CREATED', 'CAPA_UPDATED', 'CAPA_STATE_CHANGED', 'AUDIT_CLOSED'])
    );
  });
});
