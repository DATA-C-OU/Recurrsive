/**
 * @module @recurrsive/server/routes/health
 *
 * Health check and project health score routes.
 *
 * @packageDocumentation
 */

import { HEALTH_INDEX_EXPLANATION } from '@recurrsive/engine';
import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import os from 'node:os';
import { VERSION, createLogger } from '@recurrsive/core';
import { projects, projectState } from '../project-states.js';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';

const logger = createLogger({ context: { component: 'server:routes:health' } });

/**
 * Register health check routes.
 *
 * @param app - Fastify instance.
 */
export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /health
   *
   * Basic liveness probe. Always returns 200 if the server is running.
   */
  app.get('/health', async (_request, reply) => {
    // Public: says nothing about projects (no ?project= lookup), opens nothing, and fails when the store does
    try {
      await store.get('server_state', 'current');
    } catch {
      return reply.status(503).send({ status: 'unavailable', reason: 'The store does not answer.', timestamp: new Date().toISOString(), version: VERSION });
    }
    return reply.status(200).send({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      initialized: projects.current().isInitialized(),
      version: VERSION,
    });
  });

  /**
   * GET /api/v1/health
   *
   * Alias for the root `/health` endpoint, mounted under the versioned
   * API prefix. Returns identical liveness-probe data.
   */
  app.get('/api/v1/health', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const initialized = state.isInitialized();

    return reply.status(200).send({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      initialized,
      version: VERSION,
    });
  });

  /**
   * GET /api/v1/health/detailed
   *
   * Extended health check with system-level details: memory usage,
   * CPU load, OS info, and initialization state.
   */
  app.get('/api/v1/health/detailed', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const initialized = state.isInitialized();
    const memUsage = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();

    return reply.status(200).send({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      initialized,
      version: VERSION,
      system: {
        platform: os.platform(),
        arch: os.arch(),
        node_version: process.version,
        cpus: os.cpus().length,
        load_average: os.loadavg(),
        total_memory: totalMem,
        free_memory: freeMem,
        memory_usage_percent: Math.round((memUsage.rss / totalMem) * 100),
      },
      process: {
        pid: process.pid,
        rss: memUsage.rss,
        heap_total: memUsage.heapTotal,
        heap_used: memUsage.heapUsed,
        external: memUsage.external,
      },
    });
  });

  /**
   * GET /api/v1/health-score
   *
   * Returns the computed project health score and per-dimension maturity
   * breakdown. Requires that at least one analysis has been run.
   */
  app.get('/api/v1/health-score', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    const cache = state.getAnalysisCache();
    const health = state.getHealthScore();
    if (!cache || !health) {
      return sendNoAnalysis(reply);
    }

    const { overall, dimensions } = health;
    // Score of the previous successful run of this project, when it was recorded
    const scored = state.getAnalysisHistory().filter((r) => r.status === 'success' && typeof r.healthScore === 'number');
    const previousScore = scored.length >= 2 ? scored[scored.length - 2]!.healthScore! : null;

    // Compute dimension-specific scores
    const dimScores: Record<string, number> = {};
    for (const d of dimensions) {
      dimScores[d.dimension] = d.score;
    }

    return reply.status(200).send({
      data: {
        overall: overall,
        score: overall,
        overall_health: overall,
        dimensions: dimScores,
        dimension_details: dimensions,
        previous_score: previousScore,
        /** What the number is and how it is computed (the engine's one formula). */
        formula: HEALTH_INDEX_EXPLANATION,
        change: previousScore === null ? null : overall - previousScore,
        finding_count: cache.findings.length,
        /** Open opportunities (closed ones stay in the cache for history). */
        opportunity_count: cache.opportunities.filter((o) => !['validated', 'rejected', 'archived'].includes(o.status)).length,
        analyzed_at: cache.analyzedAt,
      },
    });
  });

  /**
   * GET /api/v1/metrics/performance
   *
   * Returns derived performance metrics from the latest analysis:
   * - Analysis duration
   * - Entity density (entities per file)
   * - Issue density (findings per 1K entities)
   * - Graph coverage (relationship-to-entity ratio)
   */
  app.get('/api/v1/metrics/performance', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const cache = state.getAnalysisCache();
    if (!cache) {
      return sendNoAnalysis(reply);
    }

    try {
      const graph = state.getGraph();
      const stats = await graph.getStats();
      const totalEntities = stats.totalEntities;
      const sourceLines = (state.getFacts()?.stats ?? cache.stats)?.sourceLines ?? 0;
      const metrics = [
        { label: 'Analysis time', value: (cache.durationMs / 1000).toFixed(1), unit: 's' },
        { label: 'Source lines', value: sourceLines.toLocaleString('en-US'), unit: 'lines' },
        {
          label: 'Finding density',
          value: sourceLines > 0 ? ((cache.findings.length / sourceLines) * 1000).toFixed(1) : '0',
          unit: 'per 1K lines',
        },
        {
          label: 'Graph connectivity',
          value: totalEntities > 0 ? (stats.totalRelationships / totalEntities).toFixed(2) : '0',
          unit: 'relationships per entity',
        },
      ];

      return reply.status(200).send({ data: metrics });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('Failed to compute performance metrics', { error: message });
      return reply.status(500).send({
        error: 'Metrics computation failed',
        message,
      });
    }
  });

  // ── GET /api/v1/health/dashboard ─────────────────────────────────────
  // Dashboard health page — returns system health overview with
  // process metrics and service statuses.

  app.get('/api/v1/health/dashboard', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const memUsage = process.memoryUsage();
    const totalMem = os.totalmem();
    const health = state.isInitialized() ? state.getHealthScore() : null;
    let graph: { entities: number; relationships: number } | null = null;
    if (state.isInitialized()) {
      try {
        const stats = await state.getGraph().getStats();
        graph = { entities: stats.totalEntities, relationships: stats.totalRelationships };
      } catch (err) {
        logger.warn(`Graph stats unavailable: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const status = state.getAnalysisStatus();

    return reply.send({
      data: {
        overall_score: health?.overall ?? null,
        analysis: { phase: status.phase, completed_at: status.completedAt, error: status.error },
        graph,
        store: store.backend,
        memory_usage_percent: Math.round((memUsage.rss / totalMem) * 100),
        load_average: os.loadavg(),
        uptime_seconds: Math.round(process.uptime()),
        version: VERSION,
      },
    });
  });

  /**
   * GET /api/v1/health-score/history
   *
   * Health scores recorded at the end of each successful analysis run (the
   * same formula as /health-score), with a letter grade.
   */
  app.get('/api/v1/health-score/history', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    if (!state.isInitialized()) {
      return sendNoAnalysis(reply);
    }

    const history = state.getAnalysisHistory();
    const successfulRuns = history.filter(h => h.status === 'success');

    const scoreHistory = successfulRuns.map(entry => {
      // The score recorded when the run completed (runs before scores were stored have none)
      const score = entry.healthScore ?? null;
      if (score === null) return null;

      // Assign letter grade
      const grade = score >= 90 ? 'A' :
                    score >= 80 ? 'B' :
                    score >= 70 ? 'C' :
                    score >= 60 ? 'D' : 'F';

      return {
        timestamp: entry.completedAt,
        score,
        grade,
      };
    });

    return reply.status(200).send({ data: scoreHistory.filter((e) => e !== null) });
  });
}
