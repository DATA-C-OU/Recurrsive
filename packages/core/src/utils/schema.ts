/**
 * @module @recurrsive/core/utils/schema
 *
 * What a JSON Schema asks for, in words. The API's operations and the MCP
 * tools declare what they take as schemas, which a program reads; the
 * references people read are printed from the same schemas through this, so
 * they say what is checked.
 *
 * @packageDocumentation
 */

import { listed } from './text.js';

type Schema = Readonly<Record<string, unknown>>;

/** One field of an object: its name, what it takes in words, whether it must be given, and what it is for. */
export interface SchemaField {
  readonly name: string;
  readonly takes: string;
  readonly required: boolean;
  readonly says?: string;
}

const isSchema = (value: unknown): value is Schema => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The bounds of a number or of a count, in words; '' when it has none. */
function between(least: unknown, most: unknown): string {
  const from = typeof least === 'number' ? least : undefined;
  // zod writes the largest whole number a program holds where a schema has no upper bound of its own
  const to = typeof most === 'number' && most < Number.MAX_SAFE_INTEGER ? most : undefined;
  if (from !== undefined && to !== undefined) return `${from} to ${to}`;
  if (from !== undefined && from > Number.MIN_SAFE_INTEGER) return `${from} or more`;
  return to === undefined ? '' : `at most ${to}`;
}

const FORMATS: Readonly<Record<string, string>> = { 'date-time': 'date and time (ISO 8601)', date: 'date (ISO 8601)', email: 'email address', uri: 'address (URL)', uuid: 'id' };

function text(schema: Schema): string {
  const format = typeof schema['format'] === 'string' ? FORMATS[schema['format']] : undefined;
  if (format) return format;
  const most = schema['maxLength'];
  const least = schema['minLength'];
  // One character or more is what giving a text means
  const length = between(typeof least === 'number' && least > 1 ? least : undefined, most);
  return length ? `text, ${length} characters` : 'text';
}

function typed(type: unknown, schema: Schema): string {
  switch (type) {
    case 'string': return text(schema);
    case 'integer': case 'number': {
      const bounds = between(schema['minimum'], schema['maximum']);
      return `${type === 'integer' ? 'whole number' : 'number'}${bounds ? `, ${bounds}` : ''}`;
    }
    case 'boolean': return 'true or false';
    case 'null': return 'null';
    case 'array': {
      const count = between(schema['minItems'], schema['maxItems']);
      const each = isSchema(schema['items']) ? schemaWords(schema['items']) : 'anything';
      return count ? `list of ${count}, each ${each}` : `list of ${each}`;
    }
    case 'object': {
      const names = isSchema(schema['properties']) ? Object.keys(schema['properties']) : [];
      return names.length > 0 ? `object with ${names.join(', ')}` : 'object';
    }
    default: return 'anything';
  }
}

/** What a value of this schema is, in a few words: `critical, high or medium`, `whole number, 1 to 500 (50 when not given)`. */
export function schemaWords(schema: unknown): string {
  if (!isSchema(schema)) return 'anything';
  const given = schema['default'];
  const unless = given === undefined || typeof given === 'object' ? '' : ` (${String(given)} when not given)`;
  if (Array.isArray(schema['enum'])) return `${listed(schema['enum'].map(String), 'or')}${unless}`;
  if ('const' in schema) return String(schema['const']);
  const either = [schema['anyOf'], schema['oneOf']].find(Array.isArray);
  if (either) return `${listed([...new Set(either.map(schemaWords))], 'or')}${unless}`;
  const types = Array.isArray(schema['type']) ? schema['type'] : [schema['type']];
  return `${listed(types.map((t: unknown) => typed(t, schema)), 'or')}${unless}`;
}

/** The fields an object of this schema has, those that must be given first. */
export function schemaFields(schema: unknown): SchemaField[] {
  if (!isSchema(schema) || !isSchema(schema['properties'])) return [];
  const needed: unknown[] = Array.isArray(schema['required']) ? schema['required'] : [];
  const fields = Object.entries(schema['properties']).map(([name, field]): SchemaField => ({
    name,
    takes: schemaWords(field),
    required: needed.includes(name),
    ...(isSchema(field) && typeof field['description'] === 'string' ? { says: field['description'] } : {}),
  }));
  return [...fields.filter((f) => f.required), ...fields.filter((f) => !f.required)];
}
