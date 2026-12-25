/**
 * @module @recurrsive/core/utils/schema
 *
 * What a JSON Schema asks for, or describes, in words. The API's operations
 * and the MCP tools declare what they take as schemas, and the API's answers
 * are described by them, which a program reads; the references people read
 * are printed from the same schemas through this, so they say what is
 * checked.
 *
 * @packageDocumentation
 */

import { listed } from './text.js';

type Schema = Readonly<Record<string, unknown>>;

/** One field of an object: its name, what it takes in words, whether it must be given, and what it is for. */
export interface SchemaField {
  /** Its name; of a field inside another, with where it is: `project.slug`, `items[].id`, and `counts.*.total` in each value of an object. */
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

function typed(type: unknown, schema: Schema, fieldsFollow: boolean): string {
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
      const each = isSchema(schema['items']) ? words(schema['items'], fieldsFollow) : 'anything';
      return count ? `list of ${count}, each ${each}` : `list of ${each.replace(/^object\b/, 'objects')}`;
    }
    case 'object': {
      const names = isSchema(schema['properties']) ? Object.keys(schema['properties']) : [];
      if (names.length > 0) return fieldsFollow && !eachOf(schema['properties'] as Schema) ? 'object' : `object with ${names.join(', ')}`;
      const each = schema['additionalProperties'];
      return isSchema(each) && Object.keys(each).length > 0 ? `object, each value ${words(each, fieldsFollow)}` : 'object';
    }
    default: return 'anything';
  }
}

/** The name a schema refers to another by: the last part of `#/components/schemas/Finding`. */
const nameOf = (ref: string): string => ref.slice(ref.lastIndexOf('/') + 1);

function words(schema: unknown, fieldsFollow: boolean): string {
  if (!isSchema(schema)) return 'anything';
  if (typeof schema['$ref'] === 'string') return nameOf(schema['$ref']);
  const given = schema['default'];
  const unless = given === undefined || typeof given === 'object' ? '' : ` (${String(given)} when not given)`;
  if (Array.isArray(schema['enum'])) return `${listed(schema['enum'].map(String), 'or')}${unless}`;
  if ('const' in schema) return String(schema['const']);
  if (Array.isArray(schema['allOf'])) return listed(schema['allOf'].map((s) => words(s, fieldsFollow)), 'and');
  const either = [schema['anyOf'], schema['oneOf']].find(Array.isArray);
  if (either) return `${listed([...new Set(either.map((s) => words(s, fieldsFollow)))], 'or')}${unless}`;
  const types = Array.isArray(schema['type']) ? schema['type'] : [schema['type']];
  return `${listed(types.map((t: unknown) => typed(t, schema, fieldsFollow)), 'or')}${unless}`;
}

/** What a value of this schema is, in a few words: `critical, high or medium`, `whole number, 1 to 500 (50 when not given)`. */
export function schemaWords(schema: unknown): string {
  return words(schema, false);
}

/** The one object that every field of an object of three or more is (`security: { run, total }, data: { run, total }, …`), so that it is said once; undefined when they are not one. */
function eachOf(properties: Schema): unknown {
  const [first, ...others] = Object.values(properties);
  const same = JSON.stringify(first);
  return others.length > 1 && isSchema(first) && isSchema(first['properties']) && others.every((s) => JSON.stringify(s) === same) ? first : undefined;
}

/** The object a value holds, wherever it holds it (itself, in a list, beside null), with the way to it; undefined when it holds none, or more than one. */
function objectIn(schema: unknown, at = ''): { schema: Schema; at: string } | undefined {
  if (!isSchema(schema)) return undefined;
  if (isSchema(schema['properties'])) return objectIn(eachOf(schema['properties']), `${at}.*`) ?? { schema, at };
  if (isSchema(schema['items'])) return objectIn(schema['items'], `${at}[]`);
  if (isSchema(schema['additionalProperties'])) return objectIn(schema['additionalProperties'], `${at}.*`);
  const either = [schema['anyOf'], schema['oneOf']].find(Array.isArray)?.filter((s) => !isSchema(s) || s['type'] !== 'null');
  return either?.length === 1 ? objectIn(either[0], at) : undefined;
}

/**
 * The fields an object of this schema has, those that must be given first. A
 * field that holds an object is followed by that object's own fields, each
 * with the way to it in its name; one described elsewhere, by name, is not.
 */
export function schemaFields(schema: unknown): SchemaField[] {
  if (!isSchema(schema)) return [];
  if (Array.isArray(schema['allOf'])) return schema['allOf'].flatMap(schemaFields);
  if (!isSchema(schema['properties'])) return [];
  const needed: unknown[] = Array.isArray(schema['required']) ? schema['required'] : [];
  const fields = Object.entries(schema['properties']).map(([name, field]): SchemaField[] => {
    const inside = objectIn(field);
    return [{
      name,
      takes: words(field, inside !== undefined),
      required: needed.includes(name),
      ...(isSchema(field) && typeof field['description'] === 'string' ? { says: field['description'] } : {}),
    }, ...(inside ? schemaFields(inside.schema).map((f) => ({ ...f, name: `${name}${inside.at}.${f.name}` })) : [])];
  });
  return [...fields.filter(([f]) => f?.required), ...fields.filter(([f]) => !f?.required)].flat();
}
