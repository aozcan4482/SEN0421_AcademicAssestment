'use strict';

const { validate } = require('../../src/utils/schema');

describe('schema validation', () => {
  const schema = {
    name: { type: 'string', required: true, min: 2, max: 10 },
    age: { type: 'integer', min: 0, max: 130 },
    role: { type: 'string', enum: ['Admin', 'Jury'] },
  };

  test('accepts valid input and trims text', () => {
    const r = validate(schema, { name: '  Ada ', age: 30, role: 'Jury' });
    expect(r.errors).toEqual([]);
    expect(r.value).toEqual({ name: 'Ada', age: 30, role: 'Jury' });
  });

  test('reports missing, too long and out-of-range values', () => {
    const r = validate(schema, { name: 'x'.repeat(11), age: 200 });
    expect(r.errors).toEqual(['name must be at most 10 characters', 'age must be at most 130']);
    expect(validate(schema, {}).errors).toEqual(['name is required']);
  });

  test('rejects fields that are not in the schema (mass assignment)', () => {
    const r = validate(schema, { name: 'Ada', is_admin: true });
    expect(r.errors).toEqual(['is_admin is not allowed']);
  });

  test('rejects values outside an enum', () => {
    expect(validate(schema, { name: 'Ada', role: 'Root' }).errors[0]).toMatch(/must be one of/);
  });

  test('rejects control characters in text', () => {
    expect(validate(schema, { name: 'Ad\u0000a' }).errors).toEqual([
      'name contains invalid characters',
    ]);
  });

  test('does not accept decimals or numeric strings as integers in bodies', () => {
    expect(validate({ n: { type: 'integer' } }, { n: 1.5 }).errors).toHaveLength(1);
    expect(validate({ n: { type: 'integer' } }, { n: '7' }).errors).toHaveLength(1);
  });

  test('coerces URL parameters to ids', () => {
    const r = validate({ id: { type: 'id', required: true } }, { id: '12' }, { coerce: true });
    expect(r.value.id).toBe(12);
    expect(validate({ id: { type: 'id' } }, { id: '0' }, { coerce: true }).errors).toHaveLength(1);
    expect(
      validate({ id: { type: 'id' } }, { id: '1;DROP' }, { coerce: true }).errors
    ).toHaveLength(1);
  });

  test('validates arrays of objects and duplicates', () => {
    const s = {
      items: {
        type: 'array',
        required: true,
        minItems: 1,
        unique: true,
        items: { type: 'object', fields: { id: { type: 'id', required: true } } },
      },
    };
    expect(validate(s, { items: [{ id: 1 }, { id: 2 }] }).errors).toEqual([]);
    expect(validate(s, { items: [] }).errors).toEqual(['items must contain at least 1 item(s)']);
    expect(validate(s, { items: [{ id: 1 }, { id: 1 }] }).errors).toEqual([
      'items must not contain duplicates',
    ]);
    expect(validate(s, { items: [{ id: 1, extra: 1 }] }).errors).toEqual([
      'items[0].extra is not allowed',
    ]);
  });

  test('validates e-mail addresses and dates', () => {
    const s = { e: { type: 'email' }, d: { type: 'date' } };
    expect(validate(s, { e: 'a@b.co', d: '2026-12-05' }).errors).toEqual([]);
    expect(validate(s, { e: 'nope', d: '05.12.2026' }).errors).toHaveLength(2);
  });
});
