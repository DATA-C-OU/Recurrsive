/**
 * @module @recurrsive/server/routes/timeline
 *
 * The project's timeline: one snapshot per completed analysis, trend series
 * of the recorded scores, and events (analyses, rule-level validations, progress,
 * regressions, findings no longer detected). Built from the analysis history
 * and the outcomes ledger only (see ../timeline.ts).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import type { ServerState } from '../state.js';
import { store } from '../store.js';
import { authMiddleware } from '../middleware/auth.js';
import { buildTimeline, type StoredOutcome, type Timeline } from '../timeline.js';

/** The timeline of a project, or null before its first analysis. */
export async function timelineOf(state: ServerState): Promise<Timeline | null> {
  if (!state.isInitialized()) return null;
  const project = state.getProjectPath();
  const outcomes = (await store.all<StoredOutcome>('outcomes')).filter((o) => o.project === project);
  const titles = new Map((state.getAnalysisCache()?.opportunities ?? []).map((o) => [o.id, o.title]));
  return buildTimeline(state.getAnalysisHistory(), outcomes, (id) => titles.get(id));
}

export async function registerTimelineRoutes(app: FastifyInstance): Promise<void> {
  /** GET /api/v1/timeline: snapshots (oldest first), trends and events (newest first). */
  app.get('/api/v1/timeline', { preHandler: [authMiddleware] }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    return reply.send({ data: timeline });
  });

  /** GET /api/v1/timeline/snapshots: one per completed analysis, newest first. */
  app.get('/api/v1/timeline/snapshots', { preHandler: [authMiddleware] }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    const snapshots = [...timeline.snapshots].reverse();
    return reply.send({ data: snapshots, total: snapshots.length });
  });

  /** GET /api/v1/timeline/trends: overall health and each dimension across analyses. */
  app.get('/api/v1/timeline/trends', { preHandler: [authMiddleware] }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    return reply.send({ data: timeline.trends, total: timeline.trends.length });
  });

  /** GET /api/v1/timeline/events: newest first, paginated. */
  app.get<{ Querystring: { limit?: number; offset?: number } }>('/api/v1/timeline/events', {
    preHandler: [authMiddleware],
    schema: {
      querystring: {
        type: 'object', additionalProperties: false,
        properties: { limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 }, offset: { type: 'integer', minimum: 0, default: 0 } },
      },
    },
  }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    const limit = request.query.limit ?? 50;
    const offset = request.query.offset ?? 0;
    return reply.send({ data: timeline.events.slice(offset, offset + limit), total: timeline.events.length, limit, offset });
  });
}
