'use strict';

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool } = require('../../src/db/pool');
const { createScenario } = require('../helpers/fixtures');

const app = createApp();
const FIXTURES = path.join(__dirname, '../fixtures');
const PDF = fs.readFileSync(path.join(FIXTURES, 'sample-directive.pdf'));
const TXT = fs.readFileSync(path.join(FIXTURES, 'sample-directive.txt'));

let s;
let auditor;
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

async function login(username, password) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  return res.body.token;
}

function upload(
  who,
  { title, version = '1.0', file = PDF, name = 'yonerge.pdf', type = 'application/pdf' }
) {
  return request(app)
    .post('/api/audit/regulations')
    .set(as(who))
    .field('title', title)
    .field('version', version)
    .field('effective_date', '2026-09-01')
    .attach('file', file, { filename: name, contentType: type });
}

beforeAll(async () => {
  s = await createScenario();
  const { rows } = await pool.query(
    `INSERT INTO users (cats_username, name, role) VALUES ($1, 'Test Auditor', 'Auditor')
     RETURNING user_id, cats_username`,
    [`${s.tag}.auditor`]
  );
  auditor = { id: rows[0].user_id, username: rows[0].cats_username };
  tokens.admin = await login(s.users.admin.username, s.passwords.admin);
  tokens.auditor = await login(auditor.username, s.passwords.cats);
  tokens.jury = await login(s.users.jury1.username, s.passwords.cats);
});

afterAll(async () => {
  await pool.query('DELETE FROM regulations WHERE title LIKE $1', [`%${s.tag}%`]);
  await pool.query('DELETE FROM users WHERE user_id = $1', [auditor.id]);
  await s.cleanup();
  await pool.end();
});

describe('access', () => {
  test('auditors sign in with their own role', () => {
    expect(tokens.auditor).toEqual(expect.any(String));
  });

  test('jury members and students cannot use the audit module', async () => {
    expect((await request(app).get('/api/audit/regulations').set(as('jury'))).status).toBe(403);
    expect((await request(app).get('/api/audit/regulations')).status).toBe(401);
  });

  test('lists the automatic check catalogue', async () => {
    const res = await request(app).get('/api/audit/check-types').set(as('auditor'));
    expect(res.status).toBe(200);
    expect(res.body.map((c) => c.check_type)).toContain('MIN_JURY_PER_PROJECT');
  });
});

describe('regulation upload', () => {
  let regulationId;

  test('a PDF is stored and split into clauses', async () => {
    const res = await upload('admin', { title: `Değerlendirme Yönergesi ${s.tag}` });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      version: '1.0',
      clause_count: 7,
      original_name: 'yonerge.pdf',
    });
    expect(res.body).not.toHaveProperty('stored_name');
    regulationId = res.body.regulation_id;

    const detail = await request(app)
      .get(`/api/audit/regulations/${regulationId}`)
      .set(as('auditor'));
    expect(detail.status).toBe(200);
    expect(detail.body.clauses[2]).toMatchObject({ clause_no: '3', heading: 'Jüri oluşturulması' });
    expect(detail.body.regulation).not.toHaveProperty('stored_name');

    const log = await pool.query(
      `SELECT details FROM audit_log WHERE action = 'REGULATION_UPLOADED' AND entity_id = $1`,
      [regulationId]
    );
    expect(log.rows[0].details.clause_count).toBe(7);
  });

  test('the same version cannot be uploaded twice; a new version can', async () => {
    const title = `Değerlendirme Yönergesi ${s.tag}`;
    expect((await upload('admin', { title })).status).toBe(409);
    const v2 = await upload('auditor', {
      title,
      version: '2.0',
      file: TXT,
      name: 'yonerge.txt',
      type: 'text/plain',
    });
    expect(v2.status).toBe(201);
    const list = await request(app).get('/api/audit/regulations').set(as('auditor'));
    expect(
      list.body
        .filter((r) => r.title === title)
        .map((r) => r.version)
        .sort()
    ).toEqual(['1.0', '2.0']);
  });

  test('the original file can be downloaded by authorised users only', async () => {
    const res = await request(app)
      .get(`/api/audit/regulations/${regulationId}/file`)
      .set(as('auditor'))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('yonerge.pdf');
    expect(Buffer.compare(res.body, PDF)).toBe(0);
    const denied = await request(app)
      .get(`/api/audit/regulations/${regulationId}/file`)
      .set(as('jury'));
    expect(denied.status).toBe(403);
  });

  test('rejects files that are not regulations or cannot be analysed', async () => {
    const fake = await upload('admin', {
      title: `Sahte ${s.tag}`,
      file: Buffer.from('MZ\x90\x00binary'),
      name: 'yonerge.pdf',
    });
    expect(fake.status).toBe(415);
    const empty = await upload('admin', {
      title: `Boş ${s.tag}`,
      file: Buffer.from('kısa'),
      name: 'bos.txt',
      type: 'text/plain',
    });
    expect(empty.status).toBe(422);
    const noTitle = await request(app)
      .post('/api/audit/regulations')
      .set(as('admin'))
      .field('version', '1')
      .attach('file', TXT, { filename: 'a.txt', contentType: 'text/plain' });
    expect(noTitle.status).toBe(400);
  });

  test('unknown regulations give 404', async () => {
    expect((await request(app).get('/api/audit/regulations/999999').set(as('admin'))).status).toBe(
      404
    );
  });
});

describe('question sets', () => {
  let regulationId;
  let setId;
  let questions;
  let clauses;

  beforeAll(async () => {
    const res = await upload('admin', { title: `Soru Seti Yönergesi ${s.tag}` });
    regulationId = res.body.regulation_id;
    clauses = (await request(app).get(`/api/audit/regulations/${regulationId}`).set(as('admin')))
      .body.clauses;
  });

  test('generates a draft set where every question is linked to a clause', async () => {
    const res = await request(app)
      .post(`/api/audit/regulations/${regulationId}/question-sets`)
      .set(as('auditor'));
    expect(res.status).toBe(201);
    expect(res.body.question_set).toMatchObject({
      status: 'Draft',
      ai_provider: 'mock',
      prompt_version: 'qs-1.0',
      generated_by: auditor.id,
    });
    setId = res.body.question_set.question_set_id;
    questions = res.body.questions;
    expect(questions.length).toBeGreaterThanOrEqual(6);
    for (const q of questions) {
      expect(q.clause_no).toEqual(expect.any(String));
      expect(q.mode === 'auto').toBe(q.check_type !== null);
    }
    const jury = questions.find((q) => q.check_type === 'MIN_JURY_PER_PROJECT');
    expect(jury).toMatchObject({ clause_no: '3', parameters: { min_count: 2 }, source: 'ai' });
  });

  test('the auditor edits a question; the change is logged with old and new values', async () => {
    const q = questions.find((x) => x.check_type === 'MIN_JURY_PER_PROJECT');
    const res = await request(app)
      .patch(`/api/audit/question-sets/${setId}/questions/${q.question_id}`)
      .set(as('auditor'))
      .send({ parameters: { min_count: 3 }, text: 'Her projeye en az 3 jüri üyesi atanmış mı?' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ parameters: { min_count: 3 }, mode: 'auto' });

    const log = await pool.query(
      `SELECT old_value, new_value FROM audit_log
        WHERE action = 'QUESTION_SET_UPDATED' AND entity_id = $1 ORDER BY audit_id DESC LIMIT 1`,
      [setId]
    );
    expect(log.rows[0].old_value.parameters).toEqual({ min_count: 2 });
    expect(log.rows[0].new_value.parameters).toEqual({ min_count: 3 });
  });

  test('turning a question into a manual one clears its check', async () => {
    const q = questions.find((x) => x.check_type === 'WEIGHTS_SUM_TO_ONE');
    const res = await request(app)
      .patch(`/api/audit/question-sets/${setId}/questions/${q.question_id}`)
      .set(as('auditor'))
      .send({ mode: 'manual' });
    expect(res.body).toMatchObject({ mode: 'manual', check_type: null, parameters: {} });
  });

  test('invalid changes are refused', async () => {
    const q = questions[0];
    const url = `/api/audit/question-sets/${setId}/questions/${q.question_id}`;
    const missing = await request(app)
      .patch(url)
      .set(as('auditor'))
      .send({ mode: 'auto', check_type: 'SUBMISSION_DEADLINE', parameters: {} });
    expect(missing.status).toBe(400);
    const unknown = await request(app)
      .patch(url)
      .set(as('auditor'))
      .send({ check_type: 'RUN_SQL' });
    expect(unknown.status).toBe(400);
    const extra = await request(app).patch(url).set(as('auditor')).send({ source: 'ai' });
    expect(extra.status).toBe(400);
  });

  test('a question cannot point to a clause of another regulation', async () => {
    const other = await pool.query(
      'SELECT clause_id FROM regulation_clauses WHERE regulation_id <> $1 LIMIT 1',
      [regulationId]
    );
    const res = await request(app)
      .post(`/api/audit/question-sets/${setId}/questions`)
      .set(as('auditor'))
      .send({
        clause_id: other.rows[0].clause_id,
        section: 'X',
        text: 'Başka yönergeye ait soru?',
        mode: 'manual',
      });
    expect(res.status).toBe(400);
  });

  test('the auditor adds and removes questions', async () => {
    const added = await request(app)
      .post(`/api/audit/question-sets/${setId}/questions`)
      .set(as('auditor'))
      .send({
        clause_id: clauses[6].clause_id,
        section: 'Genel',
        text: 'Yönerge Senato kararıyla yürürlüğe girmiş mi?',
        mode: 'manual',
      });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({
      source: 'auditor',
      clause_no: '7',
      position: questions.length + 1,
    });

    const removed = await request(app)
      .delete(`/api/audit/question-sets/${setId}/questions/${added.body.question_id}`)
      .set(as('auditor'));
    expect(removed.status).toBe(204);
  });

  test('approval freezes the set', async () => {
    const res = await request(app)
      .post(`/api/audit/question-sets/${setId}/approve`)
      .set(as('admin'));
    expect(res.status).toBe(200);
    expect(res.body.question_set).toMatchObject({
      status: 'Approved',
      approved_by: s.users.admin.id,
    });

    const q = questions[0];
    const edit = await request(app)
      .patch(`/api/audit/question-sets/${setId}/questions/${q.question_id}`)
      .set(as('auditor'))
      .send({ text: 'Onaydan sonra değiştirilmiş soru metni' });
    expect(edit.status).toBe(409);
    const del = await request(app)
      .delete(`/api/audit/question-sets/${setId}/questions/${q.question_id}`)
      .set(as('auditor'));
    expect(del.status).toBe(409);
    expect(
      (await request(app).post(`/api/audit/question-sets/${setId}/approve`).set(as('admin'))).status
    ).toBe(409);
  });

  test('the database itself refuses changes to an approved set', async () => {
    await expect(
      pool.query(
        "UPDATE audit_questions SET text = 'Doğrudan veritabanından değişiklik' WHERE question_set_id = $1",
        [setId]
      )
    ).rejects.toThrow(/approved and cannot be changed/);
  });

  test('generation, editing and approval are in the audit log', async () => {
    const { rows } = await pool.query(
      `SELECT action FROM audit_log WHERE entity_type = 'question_set' AND entity_id = $1`,
      [setId]
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'QUESTION_SET_GENERATED',
        'QUESTION_SET_UPDATED',
        'QUESTION_SET_APPROVED',
      ])
    );
    const verify = await request(app).get('/api/admin/audit-log/verify').set(as('admin'));
    expect(verify.body.intact).toBe(true);
  });
});
