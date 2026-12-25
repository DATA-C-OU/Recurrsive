import { describe, expect, it } from 'vitest';
import { schemaFields, schemaMismatches, schemaWords } from '../../utils/schema.js';

describe('a value held to a schema', () => {
  const shapes = {
    Place: { type: 'object', properties: { file: { type: 'string' }, line: { type: 'number' } }, required: ['file'] },
    Tree: { type: 'object', properties: { inside: { type: 'array', items: { $ref: '#/components/schemas/Tree' } } }, required: ['inside'] },
  };
  const place = { $ref: '#/components/schemas/Place' };

  it('says each place that is not as the schema says, and never the value', () => {
    const schema = { type: 'object', properties: { places: { type: 'array', items: place }, state: { type: 'string', enum: ['open', 'closed'] }, by: { type: 'object', additionalProperties: { type: 'number' } }, free: { type: 'object', additionalProperties: {} } }, required: ['places', 'state'] };
    expect(schemaMismatches({ places: [{ file: 'a.ts', line: 1 }], state: 'open', by: { a: 1 }, free: { any: [1] } }, schema, shapes)).toEqual([]);
    const said = schemaMismatches({ places: [{ line: '1' }, { file: 'a.ts', password_hash: 's3cret' }, { file: 'b.ts', password_hash: 's3cret' }], by: { a: 'x' } }, schema, shapes);
    expect(said).toEqual(['state is not there', 'places[].file is not there', 'places[].line is not number', 'places[].password_hash is not described', 'by.* is not number']);
    expect(schemaMismatches({ places: 's3cret', state: 's3cret' }, schema, shapes)).toEqual(['places is not array', 'state is not one of open, closed']);
  });

  it('takes one of several, every part of one made of parts, and a shape that holds itself', () => {
    const ranked = { allOf: [place, { type: 'object', properties: { rank: { type: ['number', 'null'] } }, required: ['rank'] }] };
    expect(schemaMismatches({ file: 'a.ts', rank: null }, ranked, shapes)).toEqual([]);
    expect(schemaMismatches({ file: 'a.ts' }, ranked, shapes)).toEqual(['rank is not there']);
    expect(schemaMismatches(null, { anyOf: [place, { type: 'null' }] }, shapes)).toEqual([]);
    expect(schemaMismatches({ file: 1 }, { anyOf: [{ type: 'array', items: place }, place] }, shapes)).toHaveLength(1);
    expect(schemaMismatches({ inside: [{ inside: [] }, { inside: [{}] }] }, { $ref: '#/components/schemas/Tree' }, shapes)).toEqual(['inside[].inside[].inside is not there']);
    expect(schemaMismatches(7, {}, shapes)).toEqual([]);
    expect(() => schemaMismatches({}, { $ref: '#/components/schemas/Nothing' }, shapes)).toThrow('Nothing is described as #/components/schemas/Nothing');
  });
});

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
      [{ type: 'array', items: { type: 'object', properties: { id: {} } } }, 'list of objects with id'],
      [{ type: 'object', additionalProperties: { type: 'number' } }, 'object, each value number'],
      [{ type: 'object', additionalProperties: {} }, 'object'],
      [{ $ref: '#/components/schemas/Finding' }, 'Finding'],
      [{ allOf: [{ $ref: '#/components/schemas/Opportunity' }, { type: 'object', properties: { ranking: {} } }] }, 'Opportunity and object with ranking'],
      [{ anyOf: [{ $ref: '#/components/schemas/Fix' }, { type: 'null' }] }, 'Fix or null'],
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
    // An object inside is said field by field, wherever it is: itself, in a list, beside null, as each value of another; one with a name is not
    const project = { type: 'object', required: ['slug'], properties: { slug: { type: 'string', description: 'Its short name' } } };
    const answer = { type: 'object', required: ['project', 'items', 'fix'], properties: { project, items: { type: 'array', items: project }, last: { anyOf: [{ type: 'null' }, project] }, by_name: { type: 'object', additionalProperties: project }, fix: { $ref: '#/components/schemas/Fix' } } };
    expect(schemaFields(answer).map((f) => `${f.name}: ${f.takes}`)).toEqual([
      'project: object', 'project.slug: text', 'items: list of objects', 'items[].slug: text', 'fix: Fix',
      'last: null or object', 'last.slug: text', 'by_name: object, each value object', 'by_name.*.slug: text',
    ]);
    // An object whose every field is the same object says that one once, after their names
    const counted = { type: 'object', required: ['run'], properties: { run: { type: 'number' } } };
    expect(schemaFields({ type: 'object', properties: { dimensions: { type: 'object', properties: { security: counted, data: counted, product: counted } } } }).map((f) => `${f.name}: ${f.takes}`)).toEqual([
      'dimensions: object with security, data, product', 'dimensions.*.run: number',
    ]);
    expect(schemaFields({ allOf: [{ $ref: '#/components/schemas/Opportunity' }, project] })).toEqual([{ name: 'slug', takes: 'text', required: true, says: 'Its short name' }]);
    expect(schemaFields({ type: 'string' })).toEqual([]);
    expect(schemaFields(undefined)).toEqual([]);
  });
});
