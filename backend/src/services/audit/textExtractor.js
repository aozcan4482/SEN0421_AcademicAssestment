'use strict';

/**
 * Extracts plain text from an uploaded regulation (PDF or UTF-8 text).
 *
 * PDF parsing runs in a separate child process with a time and memory
 * limit, so a large or deliberately malformed file can neither block other
 * requests nor affect the API process (ISO/IEC 25010 - availability).
 */
const path = require('path');
const { fork } = require('child_process');
const HttpError = require('../../utils/HttpError');

const WORKER = path.join(__dirname, 'pdfTextWorker.js');
const PDF_TIMEOUT_MS = 30000;

function extractPdf(buffer) {
  return new Promise((resolve, reject) => {
    const unreadable = () =>
      new HttpError(422, 'The PDF could not be read. Upload a text-based (not scanned) PDF.');
    const child = fork(WORKER, [], {
      serialization: 'advanced', // sends the Buffer as binary, not as JSON
      execArgv: ['--max-old-space-size=256'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.exitCode === null) child.kill();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, unreadable()), PDF_TIMEOUT_MS);
    child.once('message', (msg) =>
      msg && typeof msg.text === 'string' ? finish(resolve, msg.text) : finish(reject, unreadable())
    );
    child.once('error', () => finish(reject, unreadable()));
    child.once('exit', () => finish(reject, unreadable()));
    child.send(buffer);
  });
}

async function extractText(buffer, extension) {
  if (extension === 'txt') return buffer.toString('utf8');
  return extractPdf(buffer);
}

module.exports = { extractText };
