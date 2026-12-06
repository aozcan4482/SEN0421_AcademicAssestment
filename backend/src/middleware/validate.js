'use strict';

/**
 * Request validation middleware (ISO/IEC 27001:2022 - A 8.28 Secure coding).
 *
 *   router.post('/x/:id', validateRequest({ params: { id: { type: 'id' } },
 *                                           body: { name: { type: 'string', max: 100 } } }), handler)
 *
 * Invalid input is rejected with 400 before it reaches any business logic.
 * The cleaned values replace req.params / req.body, and validated query
 * values are available as req.validQuery. Request bodies are strict: fields
 * that the endpoint does not expect are refused.
 */
const { validate } = require('../utils/schema');
const HttpError = require('../utils/HttpError');

class ValidationError extends HttpError {
  constructor(details) {
    super(400, `Invalid request: ${details.slice(0, 3).join('; ')}`);
    this.details = details;
  }
}

function validateRequest({ params, query, body } = {}) {
  return (req, res, next) => {
    const problems = [];
    if (params) {
      const r = validate(params, req.params, { strict: false, coerce: true });
      problems.push(...r.errors);
      req.params = { ...req.params, ...r.value };
    }
    if (query) {
      const r = validate(query, req.query, { strict: false, coerce: true });
      problems.push(...r.errors);
      req.validQuery = r.value;
    }
    if (body) {
      const r = validate(body, req.body, { strict: true });
      problems.push(...r.errors);
      req.body = r.value;
    }
    return problems.length > 0 ? next(new ValidationError(problems)) : next();
  };
}

/** Shorthand for routes whose parameters are all database ids. */
function idParams(...names) {
  return validateRequest({
    params: Object.fromEntries(names.map((n) => [n, { type: 'id', required: true }])),
  });
}

module.exports = { validateRequest, idParams, ValidationError };
