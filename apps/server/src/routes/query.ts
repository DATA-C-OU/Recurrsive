/**
 * @module @recurrsive/server/routes/query
 *
 * How every route reads its query string: it declares the parameters it
 * takes, and nothing else is accepted. A parameter a route does not take, a
 * value outside its vocabulary or a number out of range is a 400 that names
 * it, never an answer given as if it had been applied (a misspelled filter
 * must not read as "everything", nor a misspelled value as "nothing found").
 *
 * {@link registerQueryContract} makes that the default of every route
 * registered after it: one with no query schema takes no parameters, and a
 * declared schema is closed unless the route itself says otherwise.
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
    limit: { type: 'integer', minimum: 1, maximum: maxLimit, default: defaultLimit, description: `How many to return (1 to ${maxLimit}, default ${defaultLimit})` },
    offset: { type: 'integer', minimum: 0, default: 0, description: 'How many to skip (default 0)' },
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

interface QuerySchema { additionalProperties?: boolean }

/**
 * Close the query string of every route registered after this call: a route
 * that declares none takes no parameters, and one that declares some takes
 * no others. A route a third party calls with parameters of its own choosing
 * says `additionalProperties: true` itself, where it is registered.
 */
export function registerQueryContract(app: FastifyInstance): void {
  app.addHook('onRoute', (route: RouteOptions) => {
    const schema = route.schema ?? {};
    const declared = schema.querystring as QuerySchema | undefined;
    route.schema = {
      ...schema,
      querystring: declared ? { ...declared, additionalProperties: declared.additionalProperties ?? false } : queryOf({}),
    };
  });
}
