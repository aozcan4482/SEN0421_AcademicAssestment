'use strict';

const express = require('express');
const request = require('supertest');
const fs = require('fs');
const { secureUpload, sanitizeName } = require('../../src/middleware/upload');
const { errorHandler } = require('../../src/middleware/errorHandler');
const fileStorage = require('../../src/services/fileStorage');

const app = express();
app.post('/upload', secureUpload({ field: 'file', maxBytes: 1024 }), (req, res) => {
  const { buffer, ...meta } = req.uploadedFile;
  res.json({ ...meta, bytes: buffer.length });
});
app.use(errorHandler);

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const send = (buf, name, type) =>
  request(app).post('/upload').attach('file', buf, { filename: name, contentType: type });

describe('secureUpload', () => {
  test('accepts a real PDF and reports its hash', async () => {
    const res = await send(PDF, 'yonerge.pdf', 'application/pdf');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ extension: 'pdf', size: PDF.length });
    expect(res.body.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test('accepts UTF-8 text with Turkish characters', async () => {
    const res = await send(
      Buffer.from('MADDE 1 – Amaç ve kapsam şöyledir.'),
      'y.txt',
      'text/plain'
    );
    expect(res.status).toBe(200);
  });

  test('rejects a file that only claims to be a PDF', async () => {
    const fake = Buffer.from('MZ\u0090\u0000 this is an executable');
    const res = await send(fake, 'yonerge.pdf', 'application/pdf');
    expect(res.status).toBe(415);
  });

  test('rejects binary content declared as text', async () => {
    const res = await send(Buffer.from([0x41, 0x00, 0x42]), 'a.txt', 'text/plain');
    expect(res.status).toBe(415);
  });

  test('rejects other file types', async () => {
    const res = await send(Buffer.from('<script>'), 'page.html', 'text/html');
    expect(res.status).toBe(415);
  });

  test('rejects a type that does not match the extension', async () => {
    const res = await send(PDF, 'yonerge.pdf', 'text/plain');
    expect(res.status).toBe(415);
  });

  test('rejects files above the size limit', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(2048, 0x20)]);
    const res = await send(big, 'big.pdf', 'application/pdf');
    expect(res.status).toBe(413);
  });

  test('requires the file in the expected field', async () => {
    const wrong = await request(app)
      .post('/upload')
      .attach('other', PDF, { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(wrong.status).toBe(400);
    expect((await request(app).post('/upload').field('title', 'x')).status).toBe(400);
  });

  test('keeps only a harmless display name', () => {
    expect(sanitizeName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeName('a<b>|c?.pdf')).toBe('a_b__c_.pdf');
  });
});

describe('fileStorage', () => {
  test('stores files under a random name and reads them back', async () => {
    const name = await fileStorage.save(PDF, 'pdf');
    expect(name).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect((await fileStorage.read(name)).equals(PDF)).toBe(true);
    // Windows has no Unix permission bits; elsewhere only the owner may read.
    const mode = fs.statSync(fileStorage.resolve(name)).mode & 0o777;
    expect(process.platform === 'win32' || mode === 0o600).toBe(true);
    await fileStorage.remove(name);
  });

  test('refuses names that could escape the upload folder', () => {
    expect(() => fileStorage.resolve('../../secret.pdf')).toThrow('Invalid stored file name');
  });
});
