/**
 * @module @recurrsive/server/routes/inbox
 *
 * `GET /api/v1/inbox`: what to do now in a project. Its opportunities, each
 * once, in the first section it fits (came back, fails the gate, needs a
 * decision, accepted, waiting for an analysis) with why it stands there and
 * what to do about it; what the latest analysis closed; and the one thing to
 * do next. Read from the opportunities as they are, so a decision moves an
 * opportunity at once. The CLI and MCP give the same answer
 * (`projectInbox` in `@recurrsive/engine`).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { projectInbox, storedCoverage } from '@recurrsive/engine';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';

/**
 * Register the inbox route on the Fastify instance.
 *
 * @param app - The Fastify instance.
 */
export async function registerInboxRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/inbox', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const cache = state.isInitialized() ? state.getAnalysisCache() : null;
    if (!cache) return sendNoAnalysis(reply);
    const latest = state.getAnalysisHistory().filter((r) => r.status === 'success').at(-1);
    return reply.status(200).send({
      data: {
        ...projectInbox({
          opportunities: state.getOpportunities().list(),
          coverage: storedCoverage(cache.coverage),
          ...(cache.gate ? { inForce: cache.gate } : {}),
          since: latest?.startedAt ?? cache.analyzedAt,
          kept: (await state.codeSource()).kept ?? null,
        }),
        analyzed_at: cache.analyzedAt,
      },
    });
  });
}
