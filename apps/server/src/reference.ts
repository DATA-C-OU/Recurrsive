/**
 * @module server/reference
 *
 * The API as it is described to people and to programs: each area with its
 * operations, what each does, the role it needs, what it takes and what it
 * answers. It joins the table of what the operations do
 * (`routes/operations.ts`) to the routes as they are registered and to what
 * their code answers (`routes/answers.ts`), so an address, a role or a field
 * is never written a second time. The OpenAPI document, the page at `/api/docs` and the
 * reference on the website (`apps/website/scripts/references.mjs`; a test
 * compares the published copy) are printed from it.
 *
 * @packageDocumentation
 */

import { schemaFields, schemaWords, type SchemaField } from '#core';
import { routeCatalog, type Access, type CatalogRoute } from './middleware/access.js';
import { ANSWERS, SHAPES } from './routes/answers.js';
import { AREAS } from './routes/operations.js';
import { takesNothing } from './routes/query.js';
import { askedByDefault, askedInWords, EVENT_KINDS, WEBHOOK_EVENTS } from './deliveries/events.js';
import { nameOf, WEBHOOK_FORMATS } from './deliveries/formats.js';

/** What an operation answers with one status. */
export interface ApiAnswer {
  readonly status: number;
  /** The kinds of content it may be; none when there is nothing in it. */
  readonly media: readonly string[];
  /** What it holds when that is not an object said field by field: a shape's name, or `file`. */
  readonly holds?: string;
  readonly fields: SchemaField[];
  /** Of a refusal: the reasons it may give in `code`. */
  readonly codes: readonly string[];
}

/** A shape that answers are made of, described once. */
export interface ApiShape {
  readonly name: string;
  readonly says?: string;
  /** The shapes it has every field of, beside its own. */
  readonly of: readonly string[];
  readonly fields: SchemaField[];
}

/** One operation of the API. */
export interface ApiOperation {
  readonly method: string;
  /** Its address, the parts to fill in as `:name`. */
  readonly path: string;
  /** The least role it needs, or `public`. */
  readonly role: Access;
  readonly says: string;
  readonly query: SchemaField[];
  readonly body: SchemaField[];
  readonly answers: ApiAnswer[];
}

/** The operations that serve one purpose. */
export interface ApiArea {
  readonly id: string;
  readonly name: string;
  readonly says: string;
  readonly operations: ApiOperation[];
}

/** What a route declares of a request. */
export function declared(route: CatalogRoute): { query?: unknown; params?: unknown; body?: unknown } {
  const schema = route.schema ?? {};
  return { query: schema.querystring, params: schema.params, ...(takesNothing(schema.body) ? {} : { body: schema.body }) };
}

type Schema = Readonly<Record<string, unknown>>;

/** What an operation answers: those that succeed, then what it refuses, by status. */
function answersOf(key: string): ApiAnswer[] {
  return Object.entries(ANSWERS[key] ?? {}).map(([status, { media = [], schema, codes = [] }]) => {
    const fields = schemaFields(schema);
    const holds = fields.length > 0 || media.length === 0 ? undefined : schema ? schemaWords(schema) : 'file';
    return { status: Number(status), media, ...(holds ? { holds } : {}), fields, codes };
  });
}

/** Every shape that an answer or another shape refers to, by name. */
export function buildShapes(): ApiShape[] {
  return Object.entries(SHAPES).map(([name, schema]) => {
    const parts = Array.isArray(schema['allOf']) ? schema['allOf'] as Schema[] : [];
    const says = schema['description'];
    return { name, ...(typeof says === 'string' ? { says } : {}), of: parts.filter((p) => '$ref' in p).map(schemaWords), fields: schemaFields(schema) };
  });
}

/** Every area with its operations, as the routes registered on this server are. */
export function buildReference(): ApiArea[] {
  const routes = new Map(routeCatalog.map((r) => [`${r.method} ${r.url}`, r]));
  return AREAS.map((area) => ({
    id: area.id,
    name: area.name,
    says: area.says,
    operations: Object.entries(area.operations).flatMap(([key, says]) => {
      const route = routes.get(key);
      if (!route) return [];
      const { query, body } = declared(route);
      return [{ method: route.method, path: route.url, role: route.access, says, query: schemaFields(query), body: schemaFields(body), answers: answersOf(key) }];
    }),
  }));
}

/** What a webhook may be sent and in which forms, as the server has it. */
export interface DeliveryReference {
  events: Array<{ event: string; says: string }>;
  formats: Array<{ format: string; name: string; sends: string }>;
}

// recurrsive-ignore architecture.unused-export -- a seam for the tests: what it resets or shows is this module's own state, which nothing else reaches
/** What webhooks are sent: the events, and what each form is sent when nobody says. */
export function buildDeliveries(): DeliveryReference {
  return {
    events: WEBHOOK_EVENTS.map((event) => ({ event, says: EVENT_KINDS[event].description })),
    formats: WEBHOOK_FORMATS.map((format) => ({ format, name: nameOf(format), sends: askedInWords(askedByDefault(format), null) })),
  };
}
