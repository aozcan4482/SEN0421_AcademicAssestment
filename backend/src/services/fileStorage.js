'use strict';

/**
 * Stores uploaded files on disk (AUD-NFR-01).
 *
 *  - Files are written to UPLOAD_DIR, which lies outside anything the API
 *    serves; they can only be read back through code that checks access.
 *  - The stored name is a random UUID plus a fixed extension. The name the
 *    user chose is never used in a path, so it cannot be used for path
 *    traversal or to overwrite another file.
 *  - Files are created read/write for the server account only.
 */
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const config = require('../config/env');

const STORED_NAME = /^[0-9a-f-]{36}\.(pdf|txt)$/;

async function save(buffer, extension) {
  if (!['pdf', 'txt'].includes(extension)) throw new Error(`Unsupported extension: ${extension}`);
  await fs.mkdir(config.uploads.dir, { recursive: true, mode: 0o700 });
  const storedName = `${crypto.randomUUID()}.${extension}`;
  await fs.writeFile(path.join(config.uploads.dir, storedName), buffer, {
    mode: 0o600,
    flag: 'wx',
  });
  return storedName;
}

function resolve(storedName) {
  if (!STORED_NAME.test(storedName)) throw new Error('Invalid stored file name');
  return path.join(config.uploads.dir, storedName);
}

async function read(storedName) {
  return fs.readFile(resolve(storedName));
}

async function remove(storedName) {
  await fs.rm(resolve(storedName), { force: true });
}

module.exports = { save, read, remove, resolve };
