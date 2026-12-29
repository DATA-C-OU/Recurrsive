/**
 * @module @recurrsive/server/routes/search
 *
 * One search over the latest analysis: opportunities, findings and entities.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';
import { placeLine, placeName, type OpportunityStatus, type Severity, type SourceLocation } from '@recurrsive/core';
import { CLOSED_STATUSES } from '@recurrsive/opportunities';
import { projectState } from '../project-states.js';
import type { ServerState } from '../state.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendError } from '../middleware/error-handler.js';
import * as Q from './query.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

const SEARCH_SCOPES = ['findings', 'opportunities', 'entities', 'all'] as const;

type Kind = 'opportunity' | 'finding' | 'entity';

const SCOPE_KIND: Readonly<Record<Exclude<(typeof SEARCH_SCOPES)[number], 'all'>, Kind>> = { findings: 'finding', opportunities: 'opportunity', entities: 'entity' };

interface SearchQuery {
  q: string;
  scope: (typeof SEARCH_SCOPES)[number];
  limit: number;
}

/** What a search found: enough to choose it from a list, and to open it by its id. */
interface SearchResult {
  type: Kind;
  id: string;
  name: string;
  /** What holds the terms: the name, or the text or place that does when the name has none. */
  match: string;
  /** Where it is, its first place when there are several. */
  place: string | null;
  /** Of a finding or an opportunity. */
  severity?: Severity;
  /** Of an opportunity: where its decision stands. */
  status?: OpportunityStatus;
  /** Of an entity: `file`, `function`, `api_route`, … */
  entity_type?: string;
}

/** What may match, in the order of its kind. */
interface Candidate extends Omit<SearchResult, 'match'> {
  /** What is read besides its name. */
  texts: readonly string[];
  /** Its whole name, a file's path: asked for in full, or by its end, it is what was asked for. */
  path?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Results of one kind, at most: the closest first. */
const MOST_OF_A_KIND = 50;

/** An id as a person has it, from the CLI or an address: whole, or its first part. */
const ID_PART = /^[0-9a-f]{8}(-[0-9a-f-]*)?$/;

/** What the rest of the world calls what each rule finds, so that `ssrf` finds what it is, whatever the title says. */
const CALLED = new Map(ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => [r.id, r.knownAs] as const)));
const calledToo = (tags: readonly string[] | undefined): readonly string[] => (tags ?? []).flatMap((rule) => CALLED.get(rule) ?? []);

/** The findings and opportunities of the latest analysis: few enough to match one by one. */
function analysisItems(state: ServerState): Candidate[] {
  const cache = state.isInitialized() ? state.getAnalysisCache() : null;
  const placed = (locations: readonly SourceLocation[]) => ({ place: locations[0] ? placeLine(locations[0], null) : null, files: locations.map((l) => l.file) });
  return [
    ...(cache?.opportunities ?? []).map((o): Candidate => {
      const { place, files } = placed(o.locations);
      return { type: 'opportunity', id: o.id, name: o.title, texts: [o.problem, ...calledToo(o.tags), ...files], place, severity: o.severity, status: o.status };
    }),
    ...(cache?.findings ?? []).map((f): Candidate => {
      const { place, files } = placed(f.locations);
      return { type: 'finding', id: f.id, name: f.title, texts: [f.description, ...calledToo(f.tags), ...files], place, severity: f.severity };
    }),
  ];
}

/**
 * What a search finds: opportunities, findings and entities whose name, text
 * or file contains a term of the query (terms are separated by spaces),
 * wherever in it and whatever its case; or the one whose id it is, or begins.
 * One rule for the three kinds, the graph's own (`searchEntities`): a name
 * or a path that is the query, or a path that ends with it, first, then more of the terms in the name, and what only
 * a text holds after every name; of entities that match equally, the product's code before its tests. Where that is equal, what is to be done
 * comes before what it rests on, what is open before what is closed, and
 * then the order each kind has of its own.
 */
async function searchItems(state: ServerState, query: string, scope: SearchQuery['scope'], limit: number): Promise<SearchResult[]> {
  const q = query.toLowerCase();
  const terms = [...new Set(q.split(/\s+/).filter(Boolean))];
  if (terms.length === 0) return [];
  const wanted = scope === 'all' ? null : SCOPE_KIND[scope];
  const held = (text: string): number => terms.filter((t) => text.toLowerCase().includes(t)).length;

  const candidates = analysisItems(state);
  if ((!wanted || wanted === 'entity') && state.isInitialized()) {
    for (const e of await state.getGraph().searchEntities(query, { limit })) {
      const at = e.source_location;
      candidates.push({ type: 'entity', id: e.id, name: e.name, texts: [e.description ?? e.qualified_name, e.qualified_name], path: e.qualified_name, place: at?.file ? placeName({ ...at, file: at.file }) : null, entity_type: e.type });
    }
  }

  const found: Array<{ result: SearchResult; rank: number }> = [];
  for (const { texts, path, ...item } of candidates) {
    if (wanted && item.type !== wanted) continue;
    const full = path?.toLowerCase();
    const whole = item.name.toLowerCase() === q || full === q || full?.endsWith(`/${q}`) === true || item.id === q || (ID_PART.test(q) && item.id.startsWith(q));
    const inName = held(item.name);
    const text = inName > 0 || whole ? item.name : texts.find((t) => held(t) > 0);
    if (text === undefined) continue;
    const closed = item.status !== undefined && CLOSED_STATUSES.has(item.status);
    // Whole matches, then the terms the name holds; a closed one stands just after its equals
    found.push({ result: { ...item, match: text }, rank: (whole ? terms.length + 1 : inName) * 2 - (closed ? 1 : 0) });
  }

  // Equal ranks keep the order given: opportunities, findings, entities, each in its own
  const kept = new Map<Kind, number>();
  return found
    .sort((a, b) => b.rank - a.rank)
    .map(({ result }) => result)
    .filter(({ type }) => {
      kept.set(type, (kept.get(type) ?? 0) + 1);
      return kept.get(type)! <= limit;
    });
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
   * Search the latest analysis: opportunities, findings and entities.
   * Query parameters:
   * - q (required) — what to look for
   * - scope (optional) — 'findings' | 'opportunities' | 'entities' | 'all' (default: 'all')
   * - limit (optional) — how many of each kind, at most (default: 50, the most there are)
   */
  app.get<{ Querystring: SearchQuery }>(
    '/api/v1/search',
    {
      preHandler: [authMiddleware],
      schema: {
        querystring: Q.queryOf({
          q: { type: 'string', maxLength: 200, description: 'What to look for' },
          scope: { ...Q.oneOf(SEARCH_SCOPES, 'Where to look (default: all)'), default: 'all' },
          limit: { type: 'integer', minimum: 1, maximum: MOST_OF_A_KIND, default: MOST_OF_A_KIND, description: 'How many of each kind, at most' },
        }, ['q']),
      },
    },
    async (request, reply) => {
      const { q, scope, limit } = request.query;

      try {
        const results = await searchItems(await projectState(request), q.trim(), scope, limit);
        return reply.send({
          data: results,
          total: results.length,
          query: q.trim(),
        });
      } catch (err) {
        // A graph that could not be searched is an error, never a shorter answer
        return sendError(request, reply, err, 'Failed to search');
      }
    },
  );
}
