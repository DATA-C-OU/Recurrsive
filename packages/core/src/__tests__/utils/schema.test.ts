import { describe, expect, it } from 'vitest';
import { schemaFields, schemaWords } from '../../utils/schema.js';

describe('a JSON Schema in words', () => {
  it('says what a value is, with its bounds and what it is when not given', () => {
    const words: Array<[unknown, string]> = [
      [{ type: 'string' }, 'text'],
      [{ type: 'string', minLength: 1 }, 'text'],
      [{ type: 'string', minLength: 1, maxLength: 200 }, 'text, at most 200 characters'],
      [{ type: 'string', minLength: 8, maxLength: 128 }, 'text, 8 to 128 characters'],
      [{ type: 'string', format: 'date-time' }, 'date and time (ISO 8601)'],
      [{ type: 'string', enum: ['critical', 'high', 'medium'] }, 'critical, high or medium'],
      [{ type: 'string', enum: ['open'], default: 'open' }, 'open (open when not given)'],
      [{ type: 'integer', minimum: 1, maximum: 500, default: 50 }, 'whole number, 1 to 500 (50 when not given)'],
      [{ type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, 'whole number, 0 or more'],
      [{ type: 'number' }, 'number'],
      [{ type: 'boolean', default: false }, 'true or false (false when not given)'],
      [{ const: 'slack' }, 'slack'],
      [{ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 }, 'list of 1 to 200, each text'],
      [{ type: 'object', properties: { url: {}, token: {} } }, 'object with url, token'],
      [{ type: 'object' }, 'object'],
      [{ type: ['string', 'null'] }, 'text or null'],
      [{ anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }, 'text or list of text'],
      [{}, 'anything'],
      [undefined, 'anything'],
    ];
    for (const [schema, said] of words) expect(schemaWords(schema), JSON.stringify(schema)).toBe(said);
  });

  it('gives the fields of an object, those that must be given first, each with what it is for', () => {
    expect(schemaFields({ type: 'object', required: ['ids'], properties: { reason: { type: 'string', description: 'Why' }, ids: { type: 'array', items: { type: 'string' } } } })).toEqual([
      { name: 'ids', takes: 'list of text', required: true },
      { name: 'reason', takes: 'text', required: false, says: 'Why' },
    ]);
    expect(schemaFields({ type: 'string' })).toEqual([]);
    expect(schemaFields(undefined)).toEqual([]);
  });
});
