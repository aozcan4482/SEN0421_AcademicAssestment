'use strict';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { extractText } = require('../../src/services/audit/textExtractor');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');
const fx = require('../helpers/auditFixtures');

const app = createApp();
const PDF = fs.readFileSync(path.join(__dirname, '../fixtures/sample-directive.pdf'));
let s;
let auditor;
let other;
let auditId;
let manual;
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
const binary = (r, cb) => {
  const chunks = [];
  r.on('data', (c) => chunks.push(c));
  r.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  s = await createScenario();
  auditor = await fx.createAuditor(s);
  other = await fx.createAuditor(s, 'auditor2');
  tokens.admin = await fx.login(app, s.users.admin.username, s.passwords.admin);
  tokens.auditor = await fx.login(app, auditor.username, s.passwords.cats);
  tokens.other = await fx.login(app, other.username, s.passwords.cats);
  const { setId } = await fx.approvedQuestionSet(app, s, tokens.admin);
  const day = await fx.isolateProjectDate(s);
  const created = await request(app)
    .post('/api/audits')
    .set(as('admin'))
    .send({
      title: `Evidence audit ${s.tag}`,
      question_set_id: setId,
      auditor_id: auditor.id,
      period_start: day,
      period_end: day,
    });
  auditId = created.body.audit.audit_id;
  await request(app).post(`/api/audits/${auditId}/start`).set(as('auditor'));
  const run = await request(app).post(`/api/audits/${auditId}/run-checks`).set(as('auditor'));
  manual = run.body.questions.find((q) => q.mode === 'manual');
});

afterAll(async () => {
  await fx.cleanupAudits(s, [auditor.id, other.id]);
  await s.cleanup();
  await pool.end();
});

const attach = (who, url, file = PDF, name = 'senato-karari.pdf', type = 'application/pdf') =>
  request(app).post(url).set(as(who)).attach('file', file, { filename: name, contentType: type });

describe('answer evidence', () => {
  let evidenceId;

  test('the auditor attaches a file to a question; it is listed with the answer', async () => {
    const res = await attach(
      'auditor',
      `/api/audits/${auditId}/answers/${manual.question_id}/evidence`
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      original_name: 'senato-karari.pdf',
      question_id: manual.question_id,
    });
    expect(res.body).not.toHaveProperty('stored_name');
    evidenceId = res.body.evidence_id;
    const detail = await request(app).get(`/api/audits/${auditId}`).set(as('auditor'));
    const q = detail.body.questions.find((x) => x.question_id === manual.question_id);
    expect(q.evidence.map((e) => e.evidence_id)).toEqual([evidenceId]);
  });

  test('uploads are checked and restricted to the assigned auditor', async () => {
    const url = `/api/audits/${auditId}/answers/${manual.question_id}/evidence`;
    expect((await attach('other', url)).status).toBe(403);
    expect((await attach('auditor', url, Buffer.from('MZ\x90binary'), 'x.pdf')).status).toBe(415);
    expect((await attach('auditor', `/api/audits/${auditId}/answers/999999/evidence`)).status).toBe(
      404
    );
  });

  test('downloads return the original file to authorised users only', async () => {
    const res = await request(app)
      .get(`/api/audits/evidence/${evidenceId}`)
      .set(as('admin'))
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('senato-karari.pdf');
    expect(Buffer.compare(res.body, PDF)).toBe(0);
    expect(
      (await request(app).get(`/api/audits/evidence/${evidenceId}`).set(as('other'))).status
    ).toBe(403);
  });
});

describe('audit report', () => {
  test('is available only after completion', async () => {
    expect(
      (await request(app).get(`/api/audits/${auditId}/report.pdf`).set(as('auditor'))).status
    ).toBe(409);
  });

  test('lists questions, findings and the compliance rate', async () => {
    await request(app)
      .put(`/api/audits/${auditId}/answers/${manual.question_id}`)
      .set(as('auditor'))
      .send({ result: 'nonconforming', note: 'Senato kararı bulunamadı.' });
    const done = await request(app).post(`/api/audits/${auditId}/complete`).set(as('auditor'));
    const rate = done.body.audit.compliance_rate;

    const res = await request(app)
      .get(`/api/audits/${auditId}/report.pdf`)
      .set(as('admin'))
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const text = await extractText(res.body, 'pdf');
    expect(text).toContain('Audit Report');
    expect(text).toContain(`Compliance rate: ${rate}%`);
    expect(text).toContain('Senato kararı bulunamadı.');
    expect(text).toContain('ADVISOR_NOT_JURY');
    expect(text).toMatch(/Audit log integrity at generation: intact/);

    const { rows } = await pool.query(
      `SELECT 1 FROM audit_log WHERE action = 'AUDIT_REPORT_GENERATED' AND entity_id = $1`,
      [auditId]
    );
    expect(rows).toHaveLength(1);
    expect(
      (await request(app).get(`/api/audits/${auditId}/report.pdf`).set(as('other'))).status
    ).toBe(403);
  });

  test('evidence can no longer be added to answers of a completed audit', async () => {
    const res = await attach(
      'auditor',
      `/api/audits/${auditId}/answers/${manual.question_id}/evidence`
    );
    expect(res.status).toBe(409);
  });
});

describe('CAPA evidence', () => {
  test('the owner attaches proof of the action; it is listed with the task', async () => {
    const detail = await request(app).get(`/api/audits/${auditId}`).set(as('admin'));
    const capa = detail.body.findings[0].capa[0];
    const url = `/api/capa/${capa.capa_id}/evidence`;
    expect((await attach('admin', url)).status).toBe(403); // not the owner yet
    await request(app)
      .patch(`/api/capa/${capa.capa_id}`)
      .set(as('auditor'))
      .send({ owner_id: s.users.admin.id, due_date: '2099-01-01' });
    const res = await attach(
      'admin',
      url,
      Buffer.from('Yeni jüri listesi onaylandı.\n'),
      'jury.txt',
      'text/plain'
    );
    expect(res.status).toBe(201);
    const task = await request(app).get(`/api/capa/${capa.capa_id}`).set(as('admin'));
    expect(task.body.evidence.map((e) => e.original_name)).toEqual(['jury.txt']);
  });
});
