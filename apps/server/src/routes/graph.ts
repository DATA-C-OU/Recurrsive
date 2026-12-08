/**
 * @module @recurrsive/server/routes/graph
 *
 * Knowledge graph query routes — entity listing, detail, and
 * neighborhood traversal.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendInternalError } from '../middleware/error-handler.js';

// ---------------------------------------------------------------------------
// Request types
// ---------------------------------------------------------------------------

interface GraphListQuery {
  type?: string;
  limit?: string;
  offset?: string;
}

/** The page a list request asks for: 50 by default, at most 500, from `offset`. */
function pageOf(query: GraphListQuery): { limit: number; offset: number } {
  const limit = query.limit ? parseInt(query.limit, 10) : 50;
  const offset = query.offset ? parseInt(query.offset, 10) : 0;
  return {
    limit: Number.isNaN(limit) ? 50 : Math.max(1, Math.min(limit, 500)),
    offset: Number.isNaN(offset) ? 0 : Math.max(0, offset),
  };
}

interface EntityParams {
  id: string;
}

interface NeighborsQuery {
  depth?: number;
}

/** Hops a neighbourhood may span: each one multiplies what is within reach. */
export const MAX_NEIGHBOR_DEPTH = 3;
/** Entities a neighbourhood returns at most (nearest first); relationships between them at most ten times as many. */
export const MAX_NEIGHBORS = 500;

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
      return sendInternalError(request, reply, err, 'Failed to fetch graph stats');
    }
  });

  /**
   * GET /api/v1/graph/entities
   *
   * List the entities of the knowledge graph, optionally of one type, a
   * page at a time, with how many there are in all. To find entities by
   * name, `GET /api/v1/graph/search`.
   *
   * Query parameters:
   * - `type` (optional) — Only entities of this type (e.g. `function`, `file`).
   * - `limit` (optional) — Maximum results (default 50, max 500).
   * - `offset` (optional) — Number of results to skip (default 0).
   */
  app.get<{ Querystring: GraphListQuery }>(
    '/api/v1/graph/entities',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { type } = request.query;
      const { limit, offset } = pageOf(request.query);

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
        return sendInternalError(request, reply, err, 'Failed to list graph entities');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities/:id
   *
   * Retrieve a single entity by UUID, including its relationships.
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

        const relationships = await graph.getRelationships(id);

        return reply.status(200).send({
          data: {
            entity,
            relationships,
          },
        });
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to fetch entity by ID');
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
          properties: { depth: { type: 'integer', minimum: 1, maximum: MAX_NEIGHBOR_DEPTH, description: `Hops from the entity (1 to ${MAX_NEIGHBOR_DEPTH}, default 1)` } },
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { id } = request.params;
      const depth = request.query.depth ?? 1;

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
              ? { note: `The neighbourhood is larger than shown: the ${MAX_NEIGHBORS} nearest entities (by distance, then id) and at most ${(MAX_NEIGHBORS * 10).toLocaleString('en-US')} relationships between them. Ask for a smaller depth to see all of a nearer one.` }
              : {}),
          },
        });
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to fetch entity neighbors');
      }
    },
  );

  /**
   * GET /api/v1/graph/entities/:id/relationships
   *
   * Return all relationships connected to a specific entity,
   * optionally filtered by direction (in, out, both).
   */
  app.get<{ Params: EntityParams; Querystring: { direction?: string } }>(
    '/api/v1/graph/entities/:id/relationships',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { id } = request.params;
      const validDirections = ['in', 'out', 'both'] as const;
      const direction = request.query.direction ?? 'both';
      if (!validDirections.includes(direction as typeof validDirections[number])) {
        return reply.status(400).send({
          error: 'Bad Request',
          message: 'direction must be "in", "out", or "both"',
        });
      }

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

        const relationships = await graph.getRelationships(id, direction as 'in' | 'out' | 'both');

        return reply.status(200).send({
          data: {
            entity_id: id,
            direction,
            relationships,
            total: relationships.length,
          },
        });
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to fetch entity relationships');
      }
    },
  );

  /**
   * GET /api/v1/graph/relationships
   *
   * List relationships in the knowledge graph, optionally filtered by
   * relationship type. Supports `limit` and `offset` for pagination.
   *
   * Query parameters:
   * - `type` (optional) — Filter by relationship type (e.g. `imports`, `calls`).
   * - `limit` (optional) — Maximum results (default 50, max 500).
   * - `offset` (optional) — Number of results to skip (default 0).
   */
  app.get<{ Querystring: GraphListQuery }>(
    '/api/v1/graph/relationships',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { type } = request.query;
      const { limit, offset } = pageOf(request.query);

      try {
        const graph = state.getGraph();

        // One query for the page and one for the count, however large the graph
        const result = await graph.listRelationships({ ...(type ? { type } : {}), limit, offset });
        return reply.status(200).send({
          data: result.data,
          total: result.total,
          limit,
          offset,
        });
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to list graph relationships');
      }
    },
  );

  /**
   * GET /api/v1/graph/search
   *
   * Entities whose name, qualified name or description contains a term
   * of the query, wherever in it and whatever its case (`analysis` finds
   * `runAnalysis`), the closest first: a name that is the query, then more
   * of the terms in the name, a name that begins with it, the shorter name.
   *
   * Query parameters:
   * - `q` (required) — Search query string.
   * - `type` (optional) — Filter by entity type.
   * - `limit` (optional) — Maximum results (default 50, max 200).
   */
  app.get<{ Querystring: { q?: string; type?: string; limit?: string } }>(
    '/api/v1/graph/search',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      const { q, type, limit: limitStr } = request.query;

      if (!q || q.trim().length === 0) {
        return reply.status(400).send({
          error: 'Bad request',
          message: 'Query parameter "q" is required.',
        });
      }

      const parsedLimit = limitStr ? parseInt(limitStr, 10) : 50;
      const limit = Number.isNaN(parsedLimit) ? 50 : Math.max(1, Math.min(parsedLimit, 200));

      try {
        const graph = state.getGraph();

        const results = await graph.searchEntities(q.trim(), { ...(type ? { type } : {}), limit });
        return reply.status(200).send({
          data: results,
          total: results.length,
          limit,
          query: q.trim(),
        });
      } catch (err) {
        return sendInternalError(request, reply, err, 'Failed to search graph entities');
      }
    },
  );
}
