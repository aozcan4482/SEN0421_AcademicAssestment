'use strict';

/**
 * Child process: receives one PDF over IPC, extracts its text and replies.
 * Running in a separate process keeps the PDF library (and its native
 * dependencies) away from the API process: a malformed file can at worst
 * end this process, never the server.
 */
process.once('message', async (data) => {
  let parser;
  try {
    const { PDFParse } = require('pdf-parse');
    parser = new PDFParse({ data: new Uint8Array(data) });
    const result = await parser.getText();
    process.send({ text: result.text }, () => process.exit(0));
  } catch (err) {
    process.send({ error: err.message }, () => process.exit(0));
  } finally {
    if (parser) await parser.destroy().catch(() => {});
  }
});
