/**
 * @module @recurrsive/server/routes/search
 *
 * Cross-entity keyword search route.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { projectState } from '../project-states.js';
import type { ServerState } from '../state.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendInternalError } from '../middleware/error-handler.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SearchQuery {
  q?: string;
  scope?: string;
}

interface SearchItem {
  type: 'finding' | 'opportunity' | 'entity';
  id: string;
  name: string;
  description: string;
}

interface SearchResult {
  type: string;
  id: string;
  name: string;
  match: string;
  score: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Entities returned for one search, at most: the graph ranks them, the best first. */
const ENTITY_RESULTS = 50;

/** The findings and opportunities of the latest analysis: few enough to match one by one. */
function analysisItems(state: ServerState): SearchItem[] {
  const cache = state.isInitialized() ? state.getAnalysisCache() : null;
  return [
    ...(cache?.findings ?? []).map((f): SearchItem => ({ type: 'finding', id: f.id, name: f.title, description: f.description })),
    ...(cache?.opportunities ?? []).map((o): SearchItem => ({ type: 'opportunity', id: o.id, name: o.title, description: o.problem })),
  ];
}

const SCOPE_TYPE: Record<string, SearchItem['type']> = { findings: 'finding', opportunities: 'opportunity', entities: 'entity' };

/**
 * What a search finds: findings, opportunities and entities whose name or
 * text contains a term of the query (terms are separated by spaces),
 * wherever in it and whatever its case. One definition for the three kinds:
 * the graph's own search applies it to every entity through its index and
 * returns the closest `ENTITY_RESULTS`; findings and opportunities are few
 * enough to read through. A match in the name ranks above one in the text.
 */
async function searchItems(state: ServerState, query: string, scope: string): Promise<SearchResult[]> {
  const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
  if (terms.length === 0) return [];
  const holds = (text: string): boolean => terms.some((t) => text.toLowerCase().includes(t));
  const wanted = scope === 'all' ? null : SCOPE_TYPE[scope] ?? scope;
  const results: SearchResult[] = [];
  const add = (item: SearchItem): void => {
    const inName = holds(item.name);
    results.push({ type: item.type, id: item.id, name: item.name, match: inName ? item.name : item.description, score: inName ? 0.9 : 0.6 });
  };
  for (const item of analysisItems(state)) {
    if ((!wanted || item.type === wanted) && (holds(item.name) || holds(item.description))) add(item);
  }
  if ((!wanted || wanted === 'entity') && state.isInitialized()) {
    for (const entity of await state.getGraph().searchEntities(query, { limit: ENTITY_RESULTS })) {
      add({ type: 'entity', id: entity.id, name: entity.name, description: entity.description ?? entity.qualified_name });
    }
  }

  // Names first; equal scores keep the order found (the graph's own ranking, for entities)
  return results.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register search routes.
 *
 * @param app - Fastify instance.
 */
export async function registerSearchRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/search
   *
   * Search across findings, opportunities, and entities by keyword.
   * Query parameters:
   * - q (required) — search query string
   * - scope (optional) — 'findings' | 'opportunities' | 'entities' | 'all' (default: 'all')
   */
  app.get<{ Querystring: SearchQuery }>(
    '/api/v1/search',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const { q, scope = 'all' } = request.query;

      if (q === undefined || typeof q !== 'string') {
        return reply.status(400).send({
          error: 'Bad request',
          message: 'Query parameter "q" is required',
        });
      }

      const validScopes = ['findings', 'opportunities', 'entities', 'all'];
      if (!validScopes.includes(scope)) {
        return reply.status(400).send({
          error: 'Bad request',
          message: `Invalid scope "${scope}". Valid scopes: ${validScopes.join(', ')}`,
        });
      }

      try {
        const results = await searchItems(await projectState(request), q.trim(), scope);
        return reply.send({
          data: results,
          total: results.length,
          query: q.trim(),
        });
      } catch (err) {
        // A graph that could not be searched is an error, never a shorter answer
        return sendInternalError(request, reply, err, 'Failed to search');
      }
    },
  );
}
