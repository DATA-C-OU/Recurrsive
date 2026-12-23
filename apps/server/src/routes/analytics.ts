/**
 * @module @recurrsive/server/routes/analytics
 *
 * Analytics routes for querying analysis trends over time and
 * top finding categories.
 *
 * Uses live analysis data from the state cache. Returns empty
 * defaults when no analysis has been run yet.
 *
 * @packageDocumentation
 */

import { isClosed } from '@recurrsive/opportunities';
import type { FastifyInstance } from 'fastify';
import { sendNoAnalysis } from './errors.js';
import { projectState } from '../project-states.js';
import type { SuccessfulRun } from '../state.js';
import { outcomesOf } from '../run-history.js';
import { authMiddleware } from '../middleware/auth.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single data point in the trend time series. */
export interface TrendPoint {
  date: string;
  findings: number;
  opportunities: number;
  /** Health score recorded for that run. */
  health: number;
}

export interface AnalyticsSummary {
  /** On record: recent runs are all kept, of older ones the last that completed in each week (run-history.ts). */
  analysis_runs: number;
  successful_runs: number;
  total_findings: number;
  open_opportunities: number;
  /** Fixes checked by re-analysis: the rule stopped reporting them after a tracked change, or after the code they were found in changed. */
  opportunities_validated: number;
  /** Stopped firing with neither, or under a rule that changed (not counted as fixes). */
  no_longer_detected: number;
  regressions: number;
  health_score: number | null;
  trends: TrendPoint[];
}

export interface CategoryStat {
  name: string;
  count: number;
  percentage: number;
}

/** Category breakdown response. */
export interface CategoriesResponse {
  categories: CategoryStat[];
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register analytics routes.
 *
 * @param app - Fastify instance.
 */
export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/analytics/summary
   *
   * Return analysis trends over time with aggregate statistics.
   * Uses live analysis data when available, returns zeros when no analysis
   * has been run yet.
   */
  app.get('/api/v1/analytics/summary', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const cache = state.isInitialized() ? state.getAnalysisCache() : null;
    if (!cache) return sendNoAnalysis(reply);

    const outcomes = await outcomesOf(state.getProjectPath());
    const history = state.getAnalysisHistory();
    const successful = history.filter((h): h is SuccessfulRun => h.status === 'success');
    const open = cache.opportunities.filter((o) => !isClosed(o)).length;

    const summary: AnalyticsSummary = {
      analysis_runs: history.length,
      successful_runs: successful.length,
      total_findings: cache.findings.length,
      open_opportunities: open,
      opportunities_validated: outcomes.filter((o) => o.kind === 'validated').length,
      no_longer_detected: outcomes.filter((o) => o.kind === 'resolved_untracked').length,
      regressions: outcomes.filter((o) => o.kind === 'regressed').length,
      health_score: state.getHealthScore()?.overall ?? null,
      trends: successful.map((h) => ({
        date: h.startedAt.split('T')[0]!,
        findings: h.findingCount,
        opportunities: h.opportunityCount,
        health: h.healthScore,
      })),
    };
    return reply.status(200).send({ data: summary });
  });

  /**
   * GET /api/v1/analytics/top-categories
   *
   * Return findings broken down by category.
   * Uses live analysis data when available, returns empty array when
   * no analysis has been run yet.
   */
  app.get('/api/v1/analytics/top-categories', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const cache = state.isInitialized() ? state.getAnalysisCache() : null;

    if (cache?.findings?.length) {
      const counts: Record<string, number> = {};
      for (const f of cache.findings) {
        const cat = f.category ?? 'other';
        counts[cat] = (counts[cat] ?? 0) + 1;
      }
      const total = cache.findings.length;
      const categories = Object.entries(counts)
        .map(([name, count]) => ({
          name,
          count,
          percentage: Math.round((count / total) * 1000) / 10,
        }))
        .sort((a, b) => b.count - a.count);

      return reply.status(200).send({ data: categories });
    }

    // No analysis data yet — return empty array
    return reply.status(200).send({
      data: [] as CategoryStat[],
    });
  });
}
