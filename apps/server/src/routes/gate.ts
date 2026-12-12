/**
 * @module @recurrsive/server/routes/gate
 *
 * `GET /api/v1/gate`: whether the project passes its gate as it stands.
 *
 * The one gate (`evaluateGate` in `@recurrsive/engine`) over the project's
 * opportunities as they are now, decisions included, by the rules in force
 * at its latest analysis: its own, read from the analyzed commit (`gate` in
 * the repository's Recurrsive configuration), or the defaults. The CLI's
 * exit code, MCP and the project's Overview give the same answer.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { describeGateRules, describeGateVerdict, evaluateGate, storedCoverage } from '@recurrsive/engine';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';
import { sendInternalError } from '../middleware/error-handler.js';

/**
 * Register the gate route on the Fastify instance.
 *
 * @param app - The Fastify instance.
 */
export async function registerGateRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/gate', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const cache = state.isInitialized() ? state.getAnalysisCache() : null;
    if (!cache) return sendNoAnalysis(reply);
    try {
      const verdict = evaluateGate({
        opportunities: state.getOpportunities().list(),
        coverage: storedCoverage(cache.coverage),
        ...(cache.gate ? { inForce: cache.gate } : {}),
      });
      return reply.status(200).send({
        data: {
          ...verdict,
          /** The verdict and the rules in force, each in the one sentence every surface says. */
          summary: describeGateVerdict(verdict),
          rules_summary: describeGateRules(verdict.in_force),
          analyzed_at: cache.analyzedAt,
        },
      });
    } catch (err) {
      return sendInternalError(request, reply, err, 'Failed to evaluate the gate');
    }
  });
}
