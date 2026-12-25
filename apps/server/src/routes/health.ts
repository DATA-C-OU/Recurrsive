/**
 * @module @recurrsive/server/routes/health
 *
 * Health check and project health score routes.
 *
 * @packageDocumentation
 */

import { isClosed } from '@recurrsive/opportunities';
import { coverageReport, HEALTH_INDEX_EXPLANATION, sameHealthScale, sizeFactor } from '@recurrsive/engine';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import os from 'node:os';
import { VERSION, createLogger, counted } from '@recurrsive/core';
import { projectState } from '../project-states.js';
import type { SuccessfulRun } from '../state.js';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { sendError } from '../middleware/error-handler.js';

const logger = createLogger({ context: { component: 'server:routes:health' } });

/**
 * The commit this server was built from, when the build recorded it
 * (`RECURRSIVE_BUILD_COMMIT`, set by the image's build from the `GIT_SHA`
 * build argument); null when it did not. What a deploy is checked against:
 * a process that restarted is not yet the build that was asked for.
 */
export function buildCommit(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const commit = env['RECURRSIVE_BUILD_COMMIT']?.trim() ?? '';
  return /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
}

/** A server that answers, as it says so. */
interface Liveness { status: 'ok'; timestamp: string; uptime: number; version: string; commit: string | null }

/** A server whose store does not answer. */
interface NotAlive { status: 'unavailable'; reason: string; timestamp: string; version: string; commit: string | null }

/** Liveness: the process answers and its store does. Says nothing about projects. */
async function liveness(reply: FastifyReply) {
  const build = { version: VERSION, commit: buildCommit() };
  try {
    await store.count('projects');
  } catch {
    const down: NotAlive = { status: 'unavailable', reason: 'The store does not answer.', timestamp: new Date().toISOString(), ...build };
    return reply.status(503).send(down);
  }
  const alive: Liveness = { status: 'ok', timestamp: new Date().toISOString(), uptime: process.uptime(), ...build };
  return reply.status(200).send(alive);
}

/**
 * Register health check routes.
 *
 * @param app - Fastify instance.
 */
export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /health
   *
   * Liveness probe (public): 200 while the process and its store answer, 503 when the store does not.
   */
  app.get('/health', async (_request, reply) => liveness(reply));

  /**
   * GET /api/v1/health
   *
   * The same liveness answer under the versioned prefix (authenticated).
   */
  app.get('/api/v1/health', { preHandler: [authMiddleware] }, async (_request, reply) => liveness(reply));

  /**
   * GET /api/v1/health/detailed
   *
   * The API server process: memory, CPU, platform. About the server, not
   * about any project.
   */
  app.get('/api/v1/health/detailed', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const memUsage = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();

    return reply.status(200).send({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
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

    const { overall, dimensions, coverage } = health;
    // Score of the previous successful run of this project, when on the same scale: a change of scale is not a change of health
    const scored = state.getAnalysisHistory().filter((r): r is SuccessfulRun => r.status === 'success');
    const previous = scored.length >= 2 ? scored[scored.length - 2]! : undefined;
    const previousScore = previous && sameHealthScale(previous.coverage?.productLines, coverage?.productLines) ? previous.healthScore : null;

    // Each dimension's score; null for one none of whose rules ran (not measured is not 100)
    const dimScores: Record<string, number | null> = {};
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
        /** What the analysis checked: the index and the scores are computed from the rules that ran. */
        coverage: coverageReport(coverage),
        previous_score: previousScore,
        /** What the number is and how it is computed (the engine's one formula). */
        formula: HEALTH_INDEX_EXPLANATION,
        /** The size the points were divided over: product lines ÷ 20,000, at least 1 (1 when not recorded). */
        size: sizeFactor(coverage?.productLines),
        change: previousScore === null ? null : overall - previousScore,
        finding_count: cache.findings.length,
        /** Open opportunities (closed ones stay in the cache for history). */
        opportunity_count: cache.opportunities.filter((o) => !isClosed(o)).length,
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
        // The model's part of it: without it one run seems many times slower than another that asked for no explanations
        ...(cache.explanations?.duration_ms !== undefined ? [{ label: 'Of it, explanations', value: (cache.explanations.duration_ms / 1000).toFixed(1), unit: 's' }] : []),
        { label: 'Source lines', value: counted(sourceLines), unit: 'lines' },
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
      return sendError(request, reply, err, 'Failed to compute performance metrics');
    }
  });

  // ── GET /api/v1/health/dashboard ─────────────────────────────────────
  // Dashboard health page — returns system health overview with
  // process metrics and service statuses.

  app.get('/api/v1/health/dashboard', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const memUsage = process.memoryUsage();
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
        memory_rss_bytes: memUsage.rss,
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
    const successfulRuns = history.filter((h): h is SuccessfulRun => h.status === 'success');
    const latestLines = successfulRuns.at(-1)?.coverage?.productLines;

    const scoreHistory = successfulRuns.map(entry => {
      // The score recorded when the run completed
      const score = entry.healthScore;

      // Assign letter grade
      const grade = score >= 90 ? 'A' :
                    score >= 80 ? 'B' :
                    score >= 70 ? 'C' :
                    score >= 60 ? 'D' : 'F';

      return {
        timestamp: entry.completedAt,
        score,
        grade,
        // Whether every rule ran (null: not recorded): a score from fewer rules is not like for like
        complete: entry.coverage ? entry.coverage.complete : null,
        // Whether it is on the latest analysis's scale: one scored before the size of the code was counted may not be
        same_scale: sameHealthScale(entry.coverage?.productLines, latestLines),
      };
    });

    return reply.status(200).send({ data: scoreHistory });
  });
}
