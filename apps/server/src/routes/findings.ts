/**
 * @module @recurrsive/server/routes/findings
 *
 * Findings query and detail routes.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import * as Q from './query.js';
import { projectState } from '../project-states.js';
import { createLogger, placesWithCode, whyNoCode } from '@recurrsive/core';
import { findingsCounted, findingsWhere, HEALTH_DIMENSIONS, type FindingsFilter } from '@recurrsive/engine';
import { authMiddleware } from '../middleware/auth.js';
import { sendError } from '../middleware/error-handler.js';

const logger = createLogger({ context: { component: 'server:routes:findings' } });

// ---------------------------------------------------------------------------
// Query types
// ---------------------------------------------------------------------------

interface FindingsQuery {
  severity?: string;
  category?: string;
  /** A health dimension: the findings in the categories it scores. */
  dimension?: string;
  analyzer?: string;
  /** A rule's ID: the findings its opportunity is made of. */
  rule?: string;
  /** A text the path of one of a finding's places contains. */
  path?: string;
  limit: number;
  offset: number;
}

interface FindingParams {
  id: string;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/** The one filter a listing of findings and its counts are asked by (`FINDINGS_FILTERS`), as a query declares it. */
const NARROWED_BY = {
  severity: Q.severity,
  category: Q.category,
  dimension: Q.oneOf(HEALTH_DIMENSIONS, 'Health dimension: the findings in the categories it scores'),
  analyzer: Q.text('Analyzer ID, as GET /api/v1/rules lists it', 100),
  rule: Q.text('Rule ID, as GET /api/v1/rules lists it: the findings its opportunity is made of', 100),
  path: Q.text('Where: a text the path of one of the finding\'s places contains, so a file or a directory (letter case aside)', 500),
};

/**
 * Register findings query routes.
 *
 * @param app - Fastify instance.
 */
export async function registerFindingsRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/findings
   *
   * The findings of the latest analysis, the most severe first, narrowed by
   * how severe, category, health dimension, analyzer, rule and where (a text
   * a place's path contains): the one filter every surface lists findings by.
   */
  app.get<{ Querystring: FindingsQuery }>(
    '/api/v1/findings',
    {
      preHandler: [authMiddleware],
      schema: { querystring: Q.queryOf({ ...NARROWED_BY, ...Q.page(50, 500) }) },
    },
    async (request, reply) => {
      const state = await projectState(request);
      try {
        const cache = state.getAnalysisCache();
        if (!cache) {
          return sendNoAnalysis(reply);
        }

        const { limit, offset, ...filter } = request.query;
        const findings = findingsWhere(cache.findings, filter);

        const total = findings.length;
        const paginated = findings.slice(offset, offset + limit);

        logger.debug(`Returning ${paginated.length} of ${total} findings`);

        return reply.status(200).send({
          data: paginated,
          total,
          offset,
          limit,
        });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to list findings');
      }
    },
  );

  // ── Static sub-paths MUST be registered BEFORE the parametric `:id` route ──
  // Fastify matches parametric routes first if registered first, so
  // `/api/v1/findings/summary` would match `:id = "summary"` if `:id`
  // is registered before the static path.

  /**
   * GET /api/v1/findings/summary
   *
   * What a listing of findings counts, asked by the listing's own filter: how
   * many it holds, and by how severe, category, analyzer and rule how many
   * findings each value has with the rest of the filter kept. Asked nothing,
   * the counts of the whole analysis.
   */
  /**
   * GET /api/v1/findings/suppressed
   *
   * What the latest analysis took out because the repository says so
   * (`recurrsive-ignore` comments, `.recurrsiveignore`), with each reason; the
   * suppressions that matched nothing (stale); those that cannot apply.
   */
  app.get('/api/v1/findings/suppressed', { preHandler: [authMiddleware] }, async (request, reply) => {
    const cache = (await projectState(request)).getAnalysisCache();
    if (!cache) return sendNoAnalysis(reply);
    const s = cache.suppressions;
    return reply.send({ data: { applied: s.applied, unused: s.unused, invalid: s.invalid } });
  });

  app.get<{ Querystring: FindingsFilter }>('/api/v1/findings/summary', { preHandler: [authMiddleware], schema: { querystring: Q.queryOf(NARROWED_BY) } }, async (request, reply) => {
    const state = await projectState(request);
    try {
      const cache = state.getAnalysisCache();
      if (!cache) {
        return sendNoAnalysis(reply);
      }
      return reply.status(200).send({ data: findingsCounted(cache.findings, request.query) });
    } catch (err) {
      return sendError(request, reply, err, 'Failed to generate findings summary');
    }
  });

  /**
   * GET /api/v1/findings/:id
   *
   * Get a specific finding by its ID, its places with the code kept for them
   * and their addresses on the repository's host.
   *
   * NOTE: This parametric route MUST be registered AFTER all static
   * sub-path routes (summary, page, categories) to prevent Fastify
   * from matching literal paths like "summary" as `:id`.
   */
  app.get<{ Params: FindingParams }>(
    '/api/v1/findings/:id',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const state = await projectState(request);
      try {
        const cache = state.getAnalysisCache();
        if (!cache) {
          return sendNoAnalysis(reply);
        }

        const finding = cache.findings.find((f) => f.id === request.params.id);

        if (!finding) {
          return reply.status(404).send({
            error: 'Finding not found',
            message: `No finding with ID "${request.params.id}"`,
          });
        }

        const source = await state.codeSource();
        const locations = placesWithCode(finding.locations, source);
        return reply.status(200).send({ data: { ...finding, locations, code_note: whyNoCode(locations, source.kept) } });
      } catch (err) {
        return sendError(request, reply, err, 'Failed to get finding');
      }
    },
  );
}
