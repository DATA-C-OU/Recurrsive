/**
 * @module @recurrsive/server/reference
 *
 * The API as it is described to people and to programs: each area with its
 * operations, what each does, the role it needs and what it takes. It joins
 * the table of what the operations do (`routes/operations.ts`) to the routes
 * as they are registered, so an address, a role or a field is never written
 * a second time. The OpenAPI document, the page at `/api/docs` and the
 * reference on the website (`apps/website/scripts/references.mjs`; a test
 * compares the published copy) are printed from it.
 *
 * @packageDocumentation
 */

import { schemaFields, type SchemaField } from '@recurrsive/core';
import { routeCatalog, type Access, type CatalogRoute } from './middleware/access.js';
import { AREAS } from './routes/operations.js';
import { takesNothing } from './routes/query.js';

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
      return [{ method: route.method, path: route.url, role: route.access, says, query: schemaFields(query), body: schemaFields(body) }];
    }),
  }));
}
