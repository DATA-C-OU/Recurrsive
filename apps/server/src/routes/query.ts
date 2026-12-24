/**
 * @module @recurrsive/server/routes/query
 *
 * How every route reads what it is sent, its query string and its body: it
 * declares what it takes, and nothing else is accepted. A name a route does
 * not take, a value outside its vocabulary or a number out of range is a 400
 * that names it, never an answer given as if it had been applied (a
 * misspelled filter must not read as "everything", nor a field that nothing
 * reads as saved).
 *
 * {@link registerRequestContract} makes that the default of every route
 * registered after it: one that declares neither takes neither, and what is
 * declared is closed unless the route itself says otherwise.
 * `?project=` is the one parameter every route takes; it is read and removed
 * before validation (see `createServer`).
 *
 * @packageDocumentation
 */

import type { FastifyInstance, RouteOptions } from 'fastify';
import { OpportunityCategorySchema, OpportunityStatusSchema, SeveritySchema } from '@recurrsive/core';

type JsonSchema = Readonly<Record<string, unknown>>;

/** The query string of a route that takes exactly these parameters. */
export function queryOf(properties: Record<string, JsonSchema>, required: readonly string[] = []): JsonSchema {
  return { type: 'object', additionalProperties: false, properties, ...(required.length > 0 ? { required: [...required] } : {}) };
}

/** `limit` and `offset` of a list: whole numbers within bounds, filled in when absent. */
export function page(defaultLimit: number, maxLimit: number): { limit: JsonSchema; offset: JsonSchema } {
  return {
    limit: { type: 'integer', minimum: 1, maximum: maxLimit, default: defaultLimit, description: 'How many to return' },
    offset: { type: 'integer', minimum: 0, default: 0, description: 'How many to skip' },
  };
}

/** A filter that takes one of a closed list of values. */
export function oneOf(values: readonly string[], description: string): JsonSchema {
  return { type: 'string', enum: [...values], description };
}

/** A free-text filter, bounded. */
export function text(description: string, maxLength = 200): JsonSchema {
  return { type: 'string', minLength: 1, maxLength, description };
}

/** The vocabularies filters share, from the one place that defines them. */
export const severity = oneOf(SeveritySchema.options, 'Severity');
export const category = oneOf(OpportunityCategorySchema.options, 'Category');
export const opportunityStatus = oneOf([...OpportunityStatusSchema.options, 'open', 'closed'], 'A status, or "open" (not yet decided or resolved) or "closed"');

/** The body of a route that takes exactly these fields. */
export const bodyOf = queryOf;

/** The body of a route that takes none: nothing, or an object with nothing in it, as many clients send. */
const NO_BODY: JsonSchema = { type: ['object', 'null'], additionalProperties: false, properties: {} };

/** Whether a route takes no body: it declared none, or it is one that has none (GET). */
export const takesNothing = (body: unknown): boolean => body === undefined || body === NO_BODY;

/** A declared object that says nothing of other names takes no others. */
function closed(schema: unknown): unknown {
  if (typeof schema !== 'object' || schema === null || !('type' in schema) || schema.type !== 'object') return schema;
  return { additionalProperties: false, ...schema };
}

const WITHOUT_BODY = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Close the query string and the body of every route registered after this
 * call: a route that declares none takes none, and one that declares some
 * takes no others. A route a third party calls with what it chooses (GitHub's
 * deliveries) says so itself, where it is registered.
 */
export function registerRequestContract(app: FastifyInstance): void {
  app.addHook('onRoute', (route: RouteOptions) => {
    const schema = route.schema ?? {};
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const bodiless = methods.every((m) => WITHOUT_BODY.has(m.toUpperCase()));
    route.schema = {
      ...schema,
      querystring: schema.querystring ? closed(schema.querystring) : queryOf({}),
      ...(bodiless ? {} : { body: schema.body === undefined ? NO_BODY : closed(schema.body) }),
    };
  });
}
