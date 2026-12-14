'use strict';

/** Content-Disposition that keeps non-ASCII file names (RFC 6266 / 5987). */
function attachment(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Sends a stored file as a download that browsers never render inline. */
function sendDownload(res, { buffer, fileName, mimeType }) {
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': attachment(fileName),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(buffer);
}

module.exports = { attachment, sendDownload };
