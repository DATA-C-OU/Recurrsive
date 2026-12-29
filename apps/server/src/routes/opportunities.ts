/**
 * @module @recurrsive/server/routes/opportunities
 *
 * Routes for opportunities: list, detail and decisions.
 *
 * @packageDocumentation
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { exampleFor } from '@recurrsive/analyzers';
import { casesOf, InvalidTransitionError, OpportunityNotFoundError, rankingOf, ruleOf } from '@recurrsive/opportunities';
import type { OpportunityCases, OpportunityManager, Ranking } from '@recurrsive/opportunities';
import type { Changed, ServerState } from '../state.js';
import { gitHubSlug, type Opportunity, type RuleExample } from '@recurrsive/core';
import { fixPrompt } from '@recurrsive/presentation';
import type { OpportunityCategory, OpportunityStatus, Severity } from '@recurrsive/core';
import { projectState } from '../project-states.js';
import { sendNoAnalysis } from './errors.js';
import * as Q from './query.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendError } from '../middleware/error-handler.js';
import { issueJson, linkOf } from '../connections/issues.js';
import { askForFix, fixesOf, openFix, type FixRequest, type OpportunityFixes } from '../fixes.js';
import type { AuthUser } from '../middleware/auth.js';
import { findProject } from '../project-records.js';


/** An opportunity and where it ranks among the project's open ones. */
type RankedOpportunity = Opportunity & { ranking: Ranking };

/**
 * Each opportunity with where it ranks among the project's open ones and what
 * its priority is made of (the rules' numbers, computed on read so they always
 * match the current decisions).
 */
function withRanking(manager: OpportunityManager, opportunities: Opportunity[]): RankedOpportunity[] {
  const ranking = rankingOf(manager.list());
  return opportunities.map((o) => ({ ...o, ranking: ranking.get(o.id)! }));
}

/** What hands an opportunity to a coding agent: the prompt, and the repository on GitHub it is of, when it is there. */
interface Fix { prompt: string; github: string | null }

/** An opportunity as its page reads it. */
interface OpportunityPage extends OpportunityCases {
  ranking: Ranking;
  /** What its rule finds and advises, shown in the language of its first place; null when its rule is no more. */
  example: RuleExample | null;
  /** What hands it to a coding agent; null when it is closed. */
  fix: Fix | null;
  /** The fixes the model wrote of its cases and what the rules said of each, and why none can be asked for. */
  fixes: OpportunityFixes;
  /** The issue it is tracked in; null when it is not. */
  issue: ReturnType<typeof issueJson> | null;
}

/** One opportunity as its page reads it: its rank, its cases in the latest analysis with their code, its fix and its issue. */
async function inFull(state: ServerState, opportunity: Opportunity): Promise<Opportunity & OpportunityPage> {
  const projectId = state.getProjectId();
  const link = projectId ? await linkOf(projectId, opportunity.id) : null;
  const source = await state.codeSource();
  const cases = casesOf(opportunity, state.getAnalysisCache()?.findings ?? [], source);
  const prompt = fixPrompt(opportunity, cases, source.commit);
  return {
    ...withRanking(state.getOpportunities(), [opportunity])[0]!, ...cases, example: exampleFor(ruleOf(opportunity), opportunity.locations[0]?.file),
    fix: prompt === null ? null : { prompt, github: source.repository ? gitHubSlug(source.repository) : null },
    fixes: await fixesOf(projectId ? await findProject(projectId) : null, source.commit, opportunity, cases, (id) => state.getOpportunities().get(id)?.title),
    issue: link ? issueJson(link) : null,
  };
}

// ---------------------------------------------------------------------------
// Query / Param schemas (type-safe request typing)
// ---------------------------------------------------------------------------

interface ListOpportunitiesQuery {
  category?: OpportunityCategory;
  /** A status, or `open` / `closed`. */
  status?: OpportunityStatus | 'open' | 'closed';
  severity?: Severity;
  limit: number;
  offset: number;
}

interface OpportunityParams {
  id: string;
}

interface DecisionBody {
  status: OpportunityStatus;
  reason?: string;
  false_positive?: boolean;
}

/** What a decision may say, the same for one opportunity and for several. */
const DECISION = {
  status: { type: 'string', enum: ['proposed', 'accepted', 'rejected', 'in_progress', 'implemented', 'validated', 'archived'], description: 'What was decided. Only an analysis sets `validated`' },
  reason: { type: 'string', maxLength: 2000, description: 'Kept with the decision and in its issue' },
  false_positive: { type: 'boolean', description: 'With a rejection: whether the finding was wrong here, which lowers its rule’s confidence in this project' },
} as const;

/** Opportunities changed by one request, at most: a list's worth. */
const IDS = { type: 'array', minItems: 1, maxItems: 200, items: { type: 'string', minLength: 1, maxLength: 64 }, description: 'The opportunities, by id' } as const;

/** Why a decision cannot be one, whatever it is made on; null when it can. */
function notADecision({ status, false_positive: falsePositive }: DecisionBody): string | null {
  // Only a re-analysis validates, so a validation always rests on the rule no longer firing
  if (status === 'validated') return '"validated" is set by re-analysis, when the rule no longer fires where it did; mark the change "implemented" and run an analysis.';
  return falsePositive !== undefined && status !== 'rejected' ? '"false_positive" goes with status "rejected" only.' : null;
}

interface UpdateStatusBody {
  status: OpportunityStatus;
  reason?: string;
  /** With "rejected": whether the finding is wrong here (lowers the rule's confidence for this project). */
  false_positive?: boolean;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register opportunity management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerOpportunityRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/opportunities
   *
   * List opportunities with optional filtering by category, status (or the
   * groups `open` and `closed`), and severity. Supports pagination via
   * limit/offset query parameters.
   */
  app.get<{ Querystring: ListOpportunitiesQuery }>(
    '/api/v1/opportunities',
    {
      preHandler: [authMiddleware],
      schema: {
        querystring: Q.queryOf({ category: Q.category, status: Q.opportunityStatus, severity: Q.severity, ...Q.page(50, 500) }),
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      const { category, status, severity, limit, offset } = request.query;

      const manager = state.getOpportunities();
      let results = manager.list({
        category,
        status,
        severity,
      });

      const total = results.length;
      results = results.slice(offset, offset + limit);

      return reply.status(200).send({
        data: withRanking(manager, results),
        total,
        limit,
        offset,
        has_more: offset + limit < total,
      });
    },
  );

  /**
   * GET /api/v1/opportunities/:id
   *
   * Retrieve a single opportunity by its UUID, with its cases in the latest
   * analysis: what is wrong, where, and the code there.
   */
  app.get<{ Params: OpportunityParams }>(
    '/api/v1/opportunities/:id',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      const { id } = request.params;
      const manager = state.getOpportunities();
      const opportunity = manager.get(id);

      if (!opportunity) {
        return reply.status(404).send({
          error: 'Not found',
          message: `Opportunity ${id} not found`,
        });
      }

      return reply.status(200).send({ data: await inFull(state, opportunity) });
    },
  );

  /**
   * PATCH /api/v1/opportunities/:id
   *
   * Update the lifecycle status of an opportunity (accept, reject, etc.).
   */
  app.patch<{ Params: OpportunityParams; Body: UpdateStatusBody }>(
    '/api/v1/opportunities/:id',
    {
      preHandler: [authMiddleware],
      schema: {
        body: {
          type: 'object',
          required: ['status'],
          additionalProperties: false,
          properties: DECISION,
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      const { id } = request.params;
      const { status, reason, false_positive: falsePositive } = request.body;
      const problem = notADecision(request.body);
      if (problem) return reply.status(400).send({ error: 'Bad Request', message: problem });

      // A project never analyzed has no opportunity to decide on
      if (!state.isInitialized()) return sendNoAnalysis(reply);

      try {
        const updated = await state.updateOpportunityStatus(id, status, reason, falsePositive);
        return reply.status(200).send({ data: await inFull(state, updated) });
      } catch (err) {
        if (err instanceof InvalidTransitionError) {
          return reply.status(409).send({ error: 'Conflict', message: err.message, allowed: err.allowed });
        }
        if (err instanceof OpportunityNotFoundError) {
          return reply.status(404).send({ error: 'Not Found', message: err.message });
        }
        return sendError(request, reply, err, 'Failed to update opportunity status');
      }
    },
  );

  /** What a fix is asked of: the opportunity as its project's latest analysis left it, and who asks. Null where there is no such opportunity. */
  async function fixRequest(request: FastifyRequest<{ Params: OpportunityParams }>): Promise<Omit<FixRequest, 'finding'> | 'no analysis' | null> {
    const state = await projectState(request);
    if (!state.isInitialized()) return 'no analysis';
    const opportunity = state.getOpportunities().get(request.params.id);
    if (!opportunity) return null;
    const projectId = state.getProjectId();
    const its = casesOf(opportunity, state.getAnalysisCache()?.findings ?? [], await state.codeSource());
    const { user } = request as typeof request & { user: AuthUser };
    return { project: projectId ? await findProject(projectId) : null, state, opportunity, its, person: user };
  }

  /**
   * POST /api/v1/opportunities/:id/fix
   *
   * Have the model write a fix of one case, which the rules then prove. The
   * answer is at once; what comes of it is on the opportunity.
   */
  app.post<{ Params: OpportunityParams; Body: { finding_id?: string } | undefined }>(
    '/api/v1/opportunities/:id/fix',
    { preHandler: [authMiddleware], schema: { body: { type: ['object', 'null'], additionalProperties: false, properties: { finding_id: { type: 'string', minLength: 1, maxLength: 64, description: 'The case to fix, by its finding; left out, the most severe one a fix can be written of' } } } } },
    async (request, reply) => {
      const its = await fixRequest(request);
      if (its === 'no analysis') return sendNoAnalysis(reply);
      if (its === null) return reply.status(404).send({ error: 'Not Found', message: `Opportunity ${request.params.id} not found` });
      return reply.status(202).send({ data: await askForFix({ ...its, finding: request.body?.finding_id }) });
    },
  );

  /**
   * POST /api/v1/opportunities/:id/fix/pull-request
   *
   * Open the proven fix of a case as a pull request in the project's own
   * repository on GitHub, where an admin allowed it.
   */
  app.post<{ Params: OpportunityParams; Body: { finding_id: string } }>(
    '/api/v1/opportunities/:id/fix/pull-request',
    { preHandler: [authMiddleware], schema: { body: { type: 'object', required: ['finding_id'], additionalProperties: false, properties: { finding_id: { type: 'string', minLength: 1, maxLength: 64, description: 'The case whose fix it is, by its finding' } } } } },
    async (request, reply) => {
      const its = await fixRequest(request);
      if (its === 'no analysis') return sendNoAnalysis(reply);
      if (its === null) return reply.status(404).send({ error: 'Not Found', message: `Opportunity ${request.params.id} not found` });
      const { asked, isNew } = await openFix({ ...its, finding: request.body.finding_id });
      return reply.status(isNew ? 201 : 200).send({ data: asked });
    },
  );

  /** What came of a change asked of several: each as it is now, and those refused with why. */
  function several(request: FastifyRequest, state: ServerState, { changed, refused }: Changed) {
    request.changedResources = changed.map((o) => o.id);
    return { data: { changed: withRanking(state.getOpportunities(), changed), refused: refused.map((e) => ({ id: e.id, message: e.message })) } };
  }

  /**
   * POST /api/v1/opportunities/decisions
   *
   * Record one decision on several opportunities. One it cannot be made on is
   * refused with why, and the others are decided.
   */
  app.post<{ Body: DecisionBody & { ids: string[] } }>(
    '/api/v1/opportunities/decisions',
    { preHandler: [authMiddleware], schema: { body: { type: 'object', required: ['ids', 'status'], additionalProperties: false, properties: { ids: IDS, ...DECISION } } } },
    async (request, reply) => {
      const state = await projectState(request);
      const { ids, status, reason, false_positive: falsePositive } = request.body;
      const problem = notADecision(request.body);
      if (problem) return reply.status(400).send({ error: 'Bad Request', message: problem });
      if (!state.isInitialized()) return sendNoAnalysis(reply);
      return reply.status(200).send(several(request, state, await state.decide(ids, status, reason, falsePositive)));
    },
  );

  /**
   * POST /api/v1/opportunities/decisions/undo
   *
   * Undo the latest decision on each of these opportunities: it is again as it
   * was before it. One decided on before the latest analysis is refused.
   */
  app.post<{ Body: { ids: string[] } }>(
    '/api/v1/opportunities/decisions/undo',
    { preHandler: [authMiddleware], schema: { body: { type: 'object', required: ['ids'], additionalProperties: false, properties: { ids: IDS } } } },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) return sendNoAnalysis(reply);
      return reply.status(200).send(several(request, state, await state.undoDecisions(request.body.ids)));
    },
  );
}
