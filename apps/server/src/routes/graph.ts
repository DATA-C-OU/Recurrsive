/**
 * @module @recurrsive/server/routes/graph
 *
 * Knowledge graph routes: entity listing, detail, connections, neighborhood traversal,
 * search, and the whole graph as one file.
 *
 * @packageDocumentation
 */

import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { EntityTypeSchema, RelationTypeSchema, type RelationType, counted } from '@recurrsive/core';
import { partAt, type Part, type SystemMap, CONNECTIONS_SHOWN, type ConnectionDirection, graphExportFormatOf, GRAPH_EXPORT_FILE_TYPES, GRAPH_EXPORT_FORMATS } from '@recurrsive/graph';
import { sendNoAnalysis } from './errors.js';
import * as Q from './query.js';
import { projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendError } from '../middleware/error-handler.js';

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

interface GraphListQuery {
  type?: string;
  limit: number;
  offset: number;
}

interface EntityParams {
  id: string;
}

interface NeighborsQuery {
  depth: number;
}

interface ConnectionsQuery {
  direction?: ConnectionDirection;
  type?: RelationType;
  limit: number;
  offset: number;
}

/** A part of the map as it stands: with what there is to do in it. */
interface MappedPart extends Part {
  /** The open opportunities with a place in it. */
  open: number;
}

/** Hops a neighbourhood may span: each one multiplies what is within reach. */
export const MAX_NEIGHBOR_DEPTH = 3;
/** Entities a neighbourhood returns at most (nearest first); relationships between them at most ten times as many. */
export const MAX_NEIGHBORS = 500;

/** The kinds of entity and of relationship the graph holds: what a `type` filter takes. */
const ENTITY_TYPE = Q.oneOf(EntityTypeSchema.options, 'Kind of entity');

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register knowledge graph query routes.
 *
 * @param app - Fastify instance.
 */
export async function registerGraphRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/graph/stats
   *
   * Return aggregate statistics about the knowledge graph: entity and
   * relationship counts, grouped by type.
   */
  app.get('/api/v1/graph/stats', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    try {
      const graph = state.getGraph();
      const stats = await graph.getStats();

      return reply.status(200).send({
        data: {
          total_entities: stats.totalEntities,
          total_relationships: stats.totalRelationships,
          entities_by_type: stats.entityCountsByType,
          relationships_by_type: stats.relationshipCountsByType,
        },
      });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to fetch graph stats');
    }
  });

  /**
   * GET /api/v1/graph/map
   *
   * The parts the system is made of (its packages, or the folders of a
   * single one), what each imports of the others, and the circles among
   * them; of the whole project, or of one folder of it.
   */
  app.get<{ Querystring: { within?: string } }>(
    '/api/v1/graph/map',
    { preHandler: [authMiddleware], schema: { querystring: Q.queryOf({ within: { type: 'string', minLength: 1, maxLength: 1000, description: 'A folder of the project, by its path: its own parts, with those outside it they import or are imported by' } }) } },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) return sendNoAnalysis(reply);
      try {
        const map = await state.getGraph().map(request.query.within?.replace(/^\/+|\/+$/g, '') ?? null);
        const open = new Map<string, number>();
        for (const { locations } of state.getOpportunities().list({ status: 'open' })) {
          for (const part of new Set(locations.map((l) => partAt(map, l.file)))) if (part !== undefined) open.set(part, (open.get(part) ?? 0) + 1);
        }
        const data: SystemMap & { parts: MappedPart[] } = { ...map, parts: map.parts.map((p) => ({ ...p, open: open.get(p.path) ?? 0 })) };
        return reply.status(200).send({ data });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to map the system');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities
   *
   * List the entities of the knowledge graph, optionally of one type, a
   * page at a time, with how many there are in all: what the most depends on
   * first, each with how many entities depend on it directly (`dependents`:
   * those that import it, need it or call it as their model). To find
   * entities by name, `GET /api/v1/graph/search`.
   *
   * Query parameters:
   * - `type` (optional) — Only entities of this type (e.g. `function`, `file`).
   * - `limit` (optional) — Maximum results (default 50, max 500).
   * - `offset` (optional) — Number of results to skip (default 0).
   */
  app.get<{ Querystring: GraphListQuery }>(
    '/api/v1/graph/entities',
    { preHandler: [authMiddleware], schema: { querystring: Q.queryOf({ type: ENTITY_TYPE, ...Q.page(50, 500) }) } },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { type, limit, offset } = request.query;

      try {
        // One query for the page and one for the count, however large the graph
        const result = await state.getGraph().listEntities({ ...(type ? { type } : {}), limit, offset });
        return reply.status(200).send({
          data: result.data,
          total: result.total,
          limit,
          offset,
        });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to list graph entities');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities/:id
   *
   * Retrieve a single entity by UUID, with what it is connected to: its own
   * relationships a kind at a time (one type, one way), each with its words
   * (`label`), how many there are (`total`) and the first of them with the
   * entity at the other end. The rest: `…/connections`, below.
   */
  app.get<{ Params: EntityParams }>(
    '/api/v1/graph/entities/:id',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { id } = request.params;

      try {
        const graph = state.getGraph();
        const entity = await graph.getEntity(id);

        if (!entity) {
          return reply.status(404).send({
            error: 'Not found',
            message: `Entity ${id} not found`,
          });
        }

        return reply.status(200).send({ data: { entity, connections: await graph.connections(id) } });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to fetch entity by ID');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities/:id/connections
   *
   * An entity's own relationships, a kind at a time, a page of each: by the
   * qualified name of the entity at the other end.
   *
   * Query parameters:
   * - `direction` (optional) — `out` (from the entity) or `in` (to it).
   * - `type` (optional) — Only relationships of this type (e.g. `imports`).
   * - `limit` (optional) — Maximum of each kind (default 20, max 200).
   * - `offset` (optional) — How many of each kind to skip (default 0).
   */
  app.get<{ Params: EntityParams; Querystring: ConnectionsQuery }>(
    '/api/v1/graph/entities/:id/connections',
    {
      preHandler: [authMiddleware],
      schema: {
        querystring: Q.queryOf({
          direction: Q.oneOf(['out', 'in'], 'From the entity (`out`) or to it (`in`)'),
          type: Q.oneOf(RelationTypeSchema.options, 'Kind of relationship'),
          ...Q.page(CONNECTIONS_SHOWN, 200),
        }),
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { id } = request.params;
      const { limit, offset } = request.query;

      try {
        const graph = state.getGraph();
        if (!(await graph.getEntity(id))) {
          return reply.status(404).send({ error: 'Not found', message: `Entity ${id} not found` });
        }
        return reply.status(200).send({ data: await graph.connections(id, request.query), limit, offset });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to fetch the connections of an entity');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities/:id/neighbors
   *
   * Traverse the knowledge graph outward from an entity to find its
   * neighborhood up to `depth` hops (default 1, at most 3), each entity
   * once with its distance (`hops`). At most 500 entities are returned, the
   * nearest first, with the relationships between them (at most 5,000);
   * `truncated` says when the neighbourhood was larger.
   */
  app.get<{ Params: EntityParams; Querystring: NeighborsQuery }>(
    '/api/v1/graph/entities/:id/neighbors',
    {
      preHandler: [authMiddleware],
      schema: {
        querystring: {
          type: 'object', additionalProperties: false,
          properties: { depth: { type: 'integer', minimum: 1, maximum: MAX_NEIGHBOR_DEPTH, default: 1, description: `Hops from the entity (1 to ${MAX_NEIGHBOR_DEPTH}, default 1)` } },
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { id } = request.params;
      const { depth } = request.query;

      try {
        const graph = state.getGraph();

        // Verify the entity exists
        const entity = await graph.getEntity(id);
        if (!entity) {
          return reply.status(404).send({
            error: 'Not found',
            message: `Entity ${id} not found`,
          });
        }

        const neighborhood = await graph.getNeighbors(id, depth, { limit: MAX_NEIGHBORS });

        return reply.status(200).send({
          data: {
            center: entity,
            entities: neighborhood.entities,
            relationships: neighborhood.relationships,
            hops: neighborhood.hops,
            depth,
            entity_count: neighborhood.entities.length,
            relationship_count: neighborhood.relationships.length,
            limit: MAX_NEIGHBORS,
            truncated: neighborhood.truncated,
            ...(neighborhood.truncated
              ? { note: `The neighbourhood is larger than shown: the ${MAX_NEIGHBORS} nearest entities (by distance, then id) and at most ${counted(MAX_NEIGHBORS * 10)} relationships between them. Ask for a smaller depth to see all of a nearer one.` }
              : {}),
          },
        });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to fetch entity neighbors');
      }
    },
  );

  /**
   * GET /api/v1/graph/export/:format
   *
   * The whole knowledge graph as one file to take away: `json` (every
   * entity and relationship as the graph holds them) or `graphml` (for the
   * tools that draw and query graphs). The one graph export
   * (`@recurrsive/graph`): the CLI's `graph --export` writes the same file.
   * It is sent as it is read, a piece at a time, whatever its size.
   */
  app.get<{ Params: { format: string } }>(
    '/api/v1/graph/export/:format',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const format = graphExportFormatOf(request.params.format);
      if (!format) {
        return reply.status(400).send({
          error: 'Unsupported graph format',
          message: `Format "${request.params.format}" is not supported. Use: ${GRAPH_EXPORT_FORMATS.join(', ')}`,
          supported_formats: [...GRAPH_EXPORT_FORMATS],
        });
      }
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      try {
        const info = state.getProjectInfo();
        const file = GRAPH_EXPORT_FILE_TYPES[format];
        // A file name from the project's name: runs of other characters become one hyphen, none at either end
        const name = `recurrsive-graph-${info.name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'project'}.${file.extension}`;
        return reply
          .header('Content-Type', file.contentType)
          .header('Content-Disposition', `attachment; filename="${name}"`)
          .send(Readable.from(state.getGraph().export(info.name, format)));
      } catch (err) {
        return sendError(request, reply, err, 'Failed to export the graph');
      }
    },
  );

  /**
   * GET /api/v1/graph/search
   *
   * Entities whose name, qualified name or description contains a term
   * of the query, wherever in it and whatever its case (`analysis` finds
   * `runAnalysis`), the closest first: a name or a path that is the query, a
   * path that ends with it, then more of the terms in the name, a name that
   * begins with it, the shorter name.
   *
   * Query parameters:
   * - `q` (required) — Search query string.
   * - `type` (optional) — Filter by entity type.
   * - `limit` (optional) — Maximum results (default 50, max 200).
   */
  app.get<{ Querystring: { q: string; type?: string; limit: number } }>(
    '/api/v1/graph/search',
    {
      preHandler: [authMiddleware],
      schema: { querystring: Q.queryOf({ q: Q.text('What to look for in entity names, qualified names and descriptions'), type: ENTITY_TYPE, limit: Q.page(50, 200).limit }, ['q']) },
    },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { type, limit } = request.query;
      const q = request.query.q.trim();

      // Only spaces: nothing to look for
      if (q.length === 0) {
        return reply.status(400).send({ error: 'Bad Request', message: 'Query parameter "q" is required.' });
      }


      try {
        const graph = state.getGraph();

        const results = await graph.searchEntities(q, { ...(type ? { type } : {}), limit });
        return reply.status(200).send({
          data: results,
          total: results.length,
          limit,
          query: q,
        });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to search graph entities');
      }
    },
  );
}
