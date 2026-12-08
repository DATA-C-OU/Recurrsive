/**
 * @module @recurrsive/server/routes/opportunities
 *
 * CRUD and export routes for opportunities.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { InvalidTransitionError, OpportunityNotFoundError, rankingOf } from '@recurrsive/opportunities';
import type { OpportunityManager, Ranking } from '@recurrsive/opportunities';
import type { Opportunity } from '@recurrsive/core';
import type { OpportunityCategory, OpportunityStatus, Severity } from '@recurrsive/core';
import type { ExportFormat } from '@recurrsive/opportunities';
import { createLogger } from '@recurrsive/core';
import { projectState } from '../project-states.js';
import { sendNoAnalysis } from './errors.js';
import { authMiddleware } from '../middleware/auth.js';

const logger = createLogger({ context: { component: 'server:routes:opportunities' } });

/**
 * Each opportunity with where it ranks among the project's open ones and what
 * its priority is made of (the rules' numbers, computed on read so they always
 * match the current decisions).
 */
function withRanking(manager: OpportunityManager, opportunities: Opportunity[]): Array<Opportunity & { ranking: Ranking }> {
  const ranking = rankingOf(manager.list());
  return opportunities.map((o) => ({ ...o, ranking: ranking.get(o.id)! }));
}

// ---------------------------------------------------------------------------
// Query / Param schemas (type-safe request typing)
// ---------------------------------------------------------------------------

interface ListOpportunitiesQuery {
  category?: OpportunityCategory;
  /** A status, or `open` / `closed`. */
  status?: OpportunityStatus | 'open' | 'closed';
  severity?: Severity;
  limit?: string;
  offset?: string;
}

interface OpportunityParams {
  id: string;
}

interface UpdateStatusBody {
  status: OpportunityStatus;
  reason?: string;
  /** With "rejected": whether the finding is wrong here (lowers the rule's confidence for this project). */
  false_positive?: boolean;
}

interface ExportParams {
  format: string;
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
        querystring: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['open', 'closed', 'proposed', 'accepted', 'rejected', 'in_progress', 'implemented', 'validated', 'archived'] },
          },
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      const { category, status, severity, limit: limitStr, offset: offsetStr } = request.query;

      const manager = state.getOpportunities();
      let results = manager.list({
        category,
        status,
        severity,
      });

      const offset = offsetStr ? parseInt(offsetStr, 10) : 0;
      const limit = limitStr ? parseInt(limitStr, 10) : 50;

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
   * Retrieve a single opportunity by its UUID.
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

      return reply.status(200).send({ data: withRanking(manager, [opportunity])[0] });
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
          properties: {
            status: { type: 'string', enum: ['proposed', 'accepted', 'rejected', 'in_progress', 'implemented', 'validated', 'archived'] },
            reason: { type: 'string', maxLength: 2000 },
            false_positive: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      const state = await projectState(request);
      const { id } = request.params;
      const { status, reason, false_positive: falsePositive } = request.body;
      if (status === 'validated') {
        // Only a re-analysis validates, so a validation always rests on the rule no longer firing
        return reply.status(400).send({
          error: 'Bad Request',
          message: '"validated" is set by re-analysis, when the rule no longer fires where it did; mark the change "implemented" and run an analysis.',
        });
      }
      if (falsePositive !== undefined && status !== 'rejected') {
        return reply.status(400).send({ error: 'Bad Request', message: '"false_positive" goes with status "rejected" only.' });
      }

      // A project never analysed has no opportunity to decide on
      if (!state.isInitialized()) return sendNoAnalysis(reply);

      try {
        const updated = await state.updateOpportunityStatus(id, status, reason, falsePositive);
        return reply.status(200).send({ data: withRanking(state.getOpportunities(), [updated])[0] });
      } catch (err) {
        if (err instanceof InvalidTransitionError) {
          return reply.status(409).send({ error: 'Conflict', message: err.message, allowed: err.allowed });
        }
        if (err instanceof OpportunityNotFoundError) {
          return reply.status(404).send({ error: 'Not Found', message: err.message });
        }
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Failed to update opportunity status', { error: message, id });
        return reply.status(500).send({ error: 'Internal Server Error', message: 'Could not update the opportunity' });
      }
    },
  );

  /**
   * GET /api/v1/opportunities/export/:format
   *
   * Export all opportunities in the specified format (json, markdown, sarif).
   */
  app.get<{ Params: ExportParams }>(
    '/api/v1/opportunities/export/:format',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      const { format } = request.params;

      const validFormats = ['json', 'markdown', 'sarif'];
      if (!validFormats.includes(format)) {
        return reply.status(400).send({
          error: 'Bad request',
          message: `Invalid format "${format}". Valid values: ${validFormats.join(', ')}`,
        });
      }


      const manager = state.getOpportunities();

      try {
        const exported = manager.export(format as ExportFormat);

        const contentTypes: Record<string, string> = {
          json: 'application/json',
          markdown: 'text/markdown',
          sarif: 'application/json',
        };

        const fileExtensions: Record<string, string> = {
          json: 'json',
          markdown: 'md',
          sarif: 'sarif.json',
        };

        const contentType = contentTypes[format] ?? 'text/plain';
        const ext = fileExtensions[format] ?? 'txt';

        return reply
          .status(200)
          .header('Content-Type', contentType)
          .header(
            'Content-Disposition',
            `attachment; filename="opportunities.${ext}"`,
          )
          .send(exported);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Failed to export opportunities', { error: message, format });
        return reply.status(500).send({
          error: 'Export failed',
          message,
        });
      }
    },
  );

  /**
   * GET /api/v1/opportunities/categories
   *
   * Return opportunity categories with counts.
   */
  app.get('/api/v1/opportunities/categories', { preHandler: [authMiddleware] }, async (request, reply) => {

    const state = await projectState(request);

    const manager = state.getOpportunities();
    const all = manager.list({});

    // Group by category
    const categoryMap = new Map<string, number>();
    for (const opp of all) {
      categoryMap.set(opp.category, (categoryMap.get(opp.category) ?? 0) + 1);
    }

    const categories = Array.from(categoryMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    return reply.status(200).send({ data: categories, total: categories.length });
  });
}
