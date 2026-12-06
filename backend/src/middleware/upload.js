'use strict';

/**
 * Secure single-file upload (AUD-NFR-01, ISO/IEC 27001:2022 - A 8.28).
 *
 *   router.post('/regulations', secureUpload({ field: 'file' }), handler)
 *
 * Checks, in order:
 *  1. one file only, in the expected field, at most UPLOAD_MAX_MB;
 *  2. the declared type is PDF or plain text;
 *  3. the CONTENT matches the type - a PDF must start with "%PDF-", a text
 *     file must be valid UTF-8 without binary bytes - so a renamed executable
 *     or script is rejected whatever its name or declared type says.
 * The file stays in memory; nothing is written to disk until the business
 * logic decides to keep it (see services/fileStorage.js).
 * The result is available as req.uploadedFile:
 *   { originalName, extension, mimeType, size, sha256, buffer }
 */
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const config = require('../config/env');
const HttpError = require('../utils/HttpError');

const TYPES = {
  pdf: {
    mime: ['application/pdf'],
    check: (buf) => buf.subarray(0, 5).toString('latin1') === '%PDF-',
  },
  txt: {
    mime: ['text/plain'],
    check: (buf) => {
      if (buf.includes(0)) return false;
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf);
        return true;
      } catch {
        return false;
      }
    },
  },
};

// eslint-disable-next-line no-control-regex -- matching control characters is the purpose
const UNSAFE_NAME_CHARS = /[\u0000-\u001F\u007F<>:"/\\|?*]/g;

/** Keeps only a harmless display name: no folders, no control characters. */
function sanitizeName(name) {
  const base = path.basename(String(name || 'file')).replace(UNSAFE_NAME_CHARS, '_');
  return base.slice(0, 200) || 'file';
}

function secureUpload({ field = 'file', allowed = ['pdf', 'txt'], maxBytes } = {}) {
  const limit = maxBytes || config.uploads.maxBytes;
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: limit, files: 1, fields: 20, fieldSize: 10 * 1024 },
  }).single(field);

  return (req, res, next) => {
    parser(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new HttpError(413, `File is larger than ${Math.round(limit / 1048576)} MB`));
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
          return next(new HttpError(400, `Send exactly one file in the "${field}" field`));
        }
        return next(new HttpError(400, 'Invalid upload'));
      }
      const file = req.file;
      if (!file) return next(new HttpError(400, `A file is required in the "${field}" field`));

      const extension = path.extname(file.originalname).slice(1).toLowerCase();
      const type = TYPES[extension];
      if (!allowed.includes(extension) || !type) {
        return next(
          new HttpError(
            415,
            `Only ${allowed.map((a) => a.toUpperCase()).join(' or ')} files are accepted`
          )
        );
      }
      if (!type.mime.includes(file.mimetype)) {
        return next(new HttpError(415, 'The declared file type does not match the extension'));
      }
      if (file.size === 0 || !type.check(file.buffer)) {
        return next(new HttpError(415, 'The file content does not match its type'));
      }

      req.uploadedFile = {
        originalName: sanitizeName(file.originalname),
        extension,
        mimeType: file.mimetype,
        size: file.size,
        sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
        buffer: file.buffer,
      };
      return next();
    });
  };
}

module.exports = { secureUpload, sanitizeName };
