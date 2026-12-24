/**
 * @module @recurrsive/mcp/tools/decisions
 *
 * The opportunities of the selected project on the Recurrsive server, and the
 * team's decisions on them. Server-backed. A decision recorded here is the
 * team's record, made as the API key's owner (an analyst or admin) and kept
 * in the audit trail: an accepted opportunity is the one the next analysis
 * verifies, and, when the project is tracked in its repository's issues, the
 * one opened there; a rejection says whether the finding was wrong here,
 * which recalibrates its rule for the project.
 *
 * - `list_server_opportunities` — the project's opportunities in rank order, filtered
 * - `get_server_opportunity` — one opportunity with its evidence, rank and issue
 * - `decide_opportunity` — record a decision: take it on, mark the work done, set it aside
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { OpportunityCategorySchema, OpportunityStatusSchema, placeName, placeShown, renderExcerpt, SeveritySchema } from '@recurrsive/core';
import { apiGet, apiGetList, apiPatch, apiErrorResult } from '../api.js';
import type { ServerOpportunity, ServerOpportunityWithCases } from '../server-types.js';
import { errorResult, jsonResult } from './result.js';
import { defineTool } from './define.js';

/** The statuses a person (or an agent acting for one) may set: "validated" is the next analysis's to set. */
const DECIDABLE = OpportunityStatusSchema.options.filter((s) => s !== 'validated');

/** One opportunity as a list shows it: enough to choose one and ask for it by id. */
function summary(o: ServerOpportunity) {
  const first = o.locations[0];
  return {
    id: o.id,
    rank: o.ranking.rank,
    title: o.title,
    severity: o.severity,
    category: o.category,
    status: o.status,
    places: o.locations.length,
    first_place: first ? placeName(first) : null,
  };
}

/** Cases given of one opportunity, at most: what an agent works through before it asks again. */
const CASES_GIVEN = 20;

/**
 * One opportunity in full, as an agent reads it: each case with its places
 * and their code as numbered text. The places and evidence a case already
 * says are not repeated; without cases (the latest analysis found nothing of
 * it) they are all there is of where it was.
 */
function inFull({ cases, evidence, locations, ...o }: ServerOpportunityWithCases) {
  if (cases.length === 0) return { ...o, evidence, locations };
  return {
    ...o,
    cases: cases.slice(0, CASES_GIVEN).map((c) => ({
      statement: c.statement,
      severity: c.severity,
      places: c.locations.map((l) => ({ at: placeShown(l).name, ...(placeShown(l).note ? { note: placeShown(l).note } : {}), ...(l.code ? { code: renderExcerpt(l.code) } : {}), ...(l.url ? { url: l.url } : {}) })),
      ...(c.evidence.length > 0 ? { evidence: c.evidence } : {}),
    })),
  };
}

/**
 * Register the decision tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerDecisionTools(server: McpServer): void {
  defineTool(
    server,
    'list_server_opportunities',
    'List the opportunities of the selected project on the Recurrsive server, in rank order (the highest priority open ' +
    'one first), as its latest analysis and the decisions recorded since leave them: id, rank, title, severity, category, ' +
    'status and where it is. Filter by status ("open" for those not yet resolved, or one status), category or severity. ' +
    'These are the team\'s opportunities, with their decisions; get_opportunities reads an analysis run in this process instead.',
    {
      status: z.enum([...OpportunityStatusSchema.options, 'open', 'closed']).optional().describe('One status, or "open" (not yet decided or resolved) or "closed"'),
      category: OpportunityCategorySchema.optional().describe('Only this category'),
      severity: SeveritySchema.optional().describe('Only this severity'),
      limit: z.number().int().min(1).max(500).optional().describe('At most this many (default 20)'),
    },
    async ({ status, category, severity, limit }) => {
      const params = new URLSearchParams({ limit: String(limit ?? 20) });
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (severity) params.set('severity', severity);
      try {
        const { items, total } = await apiGetList<ServerOpportunity>(`/api/v1/opportunities?${params.toString()}`);
        return jsonResult({ opportunities: items.map(summary), total });
      } catch (error) {
        return apiErrorResult(error, 'list the server\'s opportunities');
      }
    },
  );

  defineTool(
    server,
    'get_server_opportunity',
    'Get one opportunity of the selected project on the Recurrsive server by its id (from list_server_opportunities): ' +
    'what is wrong case by case with the code at each place (the 20 most severe cases; case_count says how many there are), recommendation, effort, impact, validation plan, rank and priority, the ' +
    'decision recorded on it with its reason, and the issue it is tracked in when its project is tracked in its ' +
    'repository\'s issues.',
    {
      id: z.string().min(1).describe('The opportunity\'s id, as list_server_opportunities returns it'),
    },
    async ({ id }) => {
      try {
        return jsonResult(inFull(await apiGet<ServerOpportunityWithCases>(`/api/v1/opportunities/${encodeURIComponent(id)}`)));
      } catch (error) {
        return apiErrorResult(error, `get opportunity ${id}`);
      }
    },
  );

  defineTool(
    server,
    'decide_opportunity',
    'Record a decision on an opportunity of the selected project on the Recurrsive server, as the API key\'s owner ' +
    '(analyst or admin; kept in the audit trail). "accepted" takes it on: the next analysis then verifies the fix, and ' +
    'a project tracked in its repository\'s issues opens one for it. "in_progress" and "implemented" follow the work. ' +
    '"rejected" sets it aside and needs false_positive: true when the finding is wrong here (lowers the rule\'s ' +
    'confidence for the project), false when it is real but not worth doing; give the reason. "archived" sets it aside ' +
    'without a judgment; "proposed" reopens it. "validated" is never set by hand: an analysis sets it when the rule no ' +
    'longer finds the problem. The server refuses a move its rules do not allow, and says which are.',
    {
      id: z.string().min(1).describe('The opportunity\'s id'),
      status: z.enum(DECIDABLE).describe('The decision'),
      reason: z.string().min(1).max(2000).optional().describe('Why, in a sentence a teammate reads (shown with the decision, and on its issue)'),
      false_positive: z.boolean().optional().describe('With "rejected" only: true when the finding is wrong here, false when it is real but not worth doing'),
    },
    async ({ id, status, reason, false_positive: falsePositive }) => {
      if (status === 'rejected' && falsePositive === undefined) {
        return errorResult('A rejection says whether the finding is wrong here: pass false_positive (true: a false positive, which lowers the rule\'s confidence for the project; false: real but not worth doing).');
      }
      if (status !== 'rejected' && falsePositive !== undefined) {
        return errorResult('false_positive goes with "rejected" only.');
      }
      try {
        const updated = await apiPatch<ServerOpportunity>(`/api/v1/opportunities/${encodeURIComponent(id)}`, {
          status,
          ...(reason ? { reason } : {}),
          ...(falsePositive !== undefined ? { false_positive: falsePositive } : {}),
        });
        return jsonResult({ ...summary(updated), decision_reason: updated.decision_reason ?? null, false_positive: updated.false_positive ?? null });
      } catch (error) {
        return apiErrorResult(error, `record "${status}" on opportunity ${id}`);
      }
    },
  );
}
