'use strict';

/**
 * Minimal declarative input validation.
 *
 * A schema maps field names to rules:
 *   { type: 'string', required?, min?, max?, trim?, pattern?, enum? }
 *   { type: 'integer', required?, min?, max? }
 *   { type: 'id', required? }                  positive integer (accepts "12" in URLs)
 *   { type: 'boolean', required? }
 *   { type: 'date', required? }                YYYY-MM-DD
 *   { type: 'email', required? }
 *   { type: 'array', required?, items, minItems?, maxItems?, unique? }
 *   { type: 'object', required?, fields }      nested schema
 *
 * validate() returns the cleaned values and a list of problems. Fields that
 * are not in the schema are reported as errors when `strict` is set, so a
 * client can never slip extra columns into an update (mass assignment).
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkValue(rule, value, path, errors, { coerce }) {
  switch (rule.type) {
    case 'string':
    case 'email': {
      if (typeof value !== 'string') return errors.push(`${path} must be text`);
      const text = rule.trim === false ? value : value.trim();
      if (rule.min !== undefined && text.length < rule.min) {
        return errors.push(`${path} must be at least ${rule.min} characters`);
      }
      if (rule.max !== undefined && text.length > rule.max) {
        return errors.push(`${path} must be at most ${rule.max} characters`);
      }
      // Control characters have no place in names, titles or reasons.
      // eslint-disable-next-line no-control-regex -- matching control characters is the purpose
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
        return errors.push(`${path} contains invalid characters`);
      }
      if (rule.type === 'email' && !EMAIL.test(text)) {
        return errors.push(`${path} must be a valid e-mail address`);
      }
      if (rule.pattern && !rule.pattern.test(text))
        return errors.push(`${path} has an invalid format`);
      if (rule.enum && !rule.enum.includes(text)) {
        return errors.push(`${path} must be one of: ${rule.enum.join(', ')}`);
      }
      return text;
    }
    case 'integer':
    case 'id': {
      let n = value;
      if (coerce && typeof value === 'string' && /^-?\d+$/.test(value)) n = Number(value);
      if (!Number.isInteger(n)) return errors.push(`${path} must be a whole number`);
      const min = rule.type === 'id' ? 1 : rule.min;
      if (min !== undefined && n < min) return errors.push(`${path} must be at least ${min}`);
      if (rule.max !== undefined && n > rule.max)
        return errors.push(`${path} must be at most ${rule.max}`);
      return n;
    }
    case 'boolean':
      if (coerce && (value === 'true' || value === 'false')) return value === 'true';
      if (typeof value !== 'boolean') return errors.push(`${path} must be true or false`);
      return value;
    case 'date': {
      if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) {
        return errors.push(`${path} must be a date (YYYY-MM-DD)`);
      }
      return value;
    }
    case 'array': {
      if (!Array.isArray(value)) return errors.push(`${path} must be a list`);
      if (rule.minItems !== undefined && value.length < rule.minItems) {
        return errors.push(`${path} must contain at least ${rule.minItems} item(s)`);
      }
      if (rule.maxItems !== undefined && value.length > rule.maxItems) {
        return errors.push(`${path} must contain at most ${rule.maxItems} items`);
      }
      const before = errors.length;
      const out = value.map((item, i) =>
        checkValue(rule.items, item, `${path}[${i}]`, errors, { coerce })
      );
      if (errors.length > before) return undefined;
      if (rule.unique && new Set(out.map((v) => JSON.stringify(v))).size !== out.length) {
        return errors.push(`${path} must not contain duplicates`);
      }
      return out;
    }
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return errors.push(`${path} must be an object`);
      }
      return validateObject(
        rule.fields,
        value,
        { strict: true, coerce, prefix: `${path}.` },
        errors
      );
    }
    default:
      throw new Error(`Unknown rule type: ${rule.type}`);
  }
}

function validateObject(schema, input, { strict, coerce, prefix = '' }, errors) {
  const source = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const [field, rule] of Object.entries(schema)) {
    const value = source[field];
    const path = `${prefix}${field}`;
    if (value === undefined || value === null || value === '') {
      if (rule.required) errors.push(`${path} is required`);
      else if (value === null && rule.nullable) out[field] = null;
      continue;
    }
    const before = errors.length;
    const clean = checkValue(rule, value, path, errors, { coerce });
    if (errors.length === before) out[field] = clean;
  }
  if (strict) {
    for (const field of Object.keys(source)) {
      if (!(field in schema)) errors.push(`${prefix}${field} is not allowed`);
    }
  }
  return out;
}

/**
 * @returns {{ value: object, errors: string[] }}
 */
function validate(schema, input, { strict = true, coerce = false } = {}) {
  const errors = [];
  const value = validateObject(schema, input, { strict, coerce }, errors);
  return { value, errors };
}

module.exports = { validate };
