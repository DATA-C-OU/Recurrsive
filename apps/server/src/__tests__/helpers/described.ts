/** What of an answer is not as the API's description says: one sentence for each. */

import { SHAPES, type Answer } from '../../routes/answers.js';

type Schema = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Schema[] => (Array.isArray(value) ? value as Schema[] : []);

/** Refused before the operation is reached, or failed as it did not expect: any operation may answer these. */
const ANY = new Set([400, 401, 403, 413, 415, 429, 500]);

/** A schema with what it refers to in its place. */
function resolved(schema: Schema): Schema {
  if (typeof schema['$ref'] !== 'string') return schema;
  const shape = SHAPES[schema['$ref'].replace('#/components/schemas/', '')];
  if (!shape) throw new Error(`Nothing is described as ${schema['$ref']}`);
  return resolved(shape);
}

/** An object of several parts as one: every field of each. */
function whole(schema: Schema): Schema {
  const of = resolved(schema);
  if (!Array.isArray(of['allOf'])) return of;
  const parts = list(of['allOf']).map(whole);
  return {
    type: 'object',
    properties: Object.assign({}, ...parts.map((p) => p['properties'])) as unknown,
    required: parts.flatMap((p) => list(p['required'])),
  };
}

const TYPES: Readonly<Record<string, (value: unknown) => boolean>> = {
  string: (v) => typeof v === 'string', number: (v) => typeof v === 'number', boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null, array: Array.isArray, object: isRecord,
};

function inObject(value: Record<string, unknown>, schema: Schema, at: string): string[] {
  const properties = isRecord(schema['properties']) ? schema['properties'] : {};
  const others = isRecord(schema['additionalProperties']) ? schema['additionalProperties'] : undefined;
  return [
    ...list(schema['required']).map(String).filter((name) => !(name in value)).map((name) => `${at}.${name} is not there`),
    ...Object.entries(value).flatMap(([name, held]) => {
      const of = Object.hasOwn(properties, name) ? properties[name] : others;
      return isRecord(of) ? inValue(held, of, `${at}.${name}`) : [`${at}.${name} is not described`];
    }),
  ];
}

export function inValue(value: unknown, schema: Schema, at: string): string[] {
  const of = whole(schema);
  if (Array.isArray(of['anyOf'])) {
    // As the one it is closest to says it
    const each = list(of['anyOf']).map((s) => inValue(value, s, at)).sort((a, b) => a.length - b.length);
    return each[0] ?? [];
  }
  if (Array.isArray(of['enum'])) return of['enum'].includes(value) ? [] : [`${at} is ${JSON.stringify(value)}, not one of ${of['enum'].join(', ')}`];
  const types = [of['type']].flat().filter((t): t is string => typeof t === 'string');
  if (types.length > 0 && !types.some((t) => TYPES[t]?.(value))) return [`${at} is ${JSON.stringify(value)?.slice(0, 80)}, not ${types.join(' or ')}`];
  if (isRecord(value) && types.includes('object')) return inObject(value, of, at);
  if (Array.isArray(value) && isRecord(of['items'])) return [...new Set(value.flatMap((v) => inValue(v, of['items'] as Schema, `${at}[]`)))];
  return [];
}

export function mismatches(described: Readonly<Record<string, Answer>>, status: number, contentType: string, payload: unknown): string[] {
  const answer = described[String(status)];
  if (!answer && !ANY.has(status)) return ['this status is not described'];
  const { media = [], schema } = answer ?? {};
  const kind = contentType.split(';')[0] ?? '';
  if (status < 400) {
    if (media.length === 0) return payload ? ['something is in it, and nothing is described'] : [];
    if (!media.includes(kind)) return [`it is ${kind || 'of no kind'}, not ${media.join(' or ')}`];
    if (!schema) return []; // a file
  }
  if (typeof payload !== 'string') return ['it is not a text'];
  // Whatever else an operation says of a status it refuses with, the refusal every operation may give is one too
  const error = { $ref: '#/components/schemas/ErrorResponse' };
  const of = status < 400 ? schema ?? {} : schema ? { anyOf: [schema, error] } : error;
  return inValue(JSON.parse(payload), of, 'it').map((problem) => problem.replace(/^it\./, ''));
}
