/**
 * @module server/routes/timeline
 *
 * The project's timeline: one snapshot per completed analysis, trend series
 * of the recorded scores, the months one by one, and events (analyses, fixes verified, progress,
 * regressions, findings no longer detected). Built from the analysis history
 * and the outcomes ledger only (see ../timeline.ts). And two runs of that
 * history compared (`GET /api/v1/analysis/compare`).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import type { Severity } from '#core';
import { sendNoAnalysis } from './errors.js';
import { page } from './query.js';
import { projectState } from '../project-states.js';
import type { RunOpportunitySummary, ServerState, SuccessfulRun } from '../state.js';
import { outcomesOf } from '../run-history.js';
import { authMiddleware } from '../middleware/auth.js';
import { buildTimeline, TIMELINE_EVENT_TYPES, type Timeline, type TimelineEventType } from '../timeline.js';

/** Two runs' counts compared: the differences, and one sentence saying them. */
interface ComparisonResult {
  /** Findings of the latest run minus the baseline's. */
  finding_delta: number;
  /** Opportunities of the latest run minus the baseline's. */
  opportunity_delta: number;
  summary: string;
}

/** A run by what it found. */
interface RunCounts {
  run_id: string;
  finding_count: number;
  opportunity_count: number;
  analyzed_at: string;
  commit?: string;
  engine_version?: string;
}

/** One opportunity that appeared or disappeared between two runs. */
interface RunDiffItem {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  occurrences: number;
  files: number;
}

/** One opportunity present in both runs whose severity or occurrence count moved. */
interface RunDiffChanged {
  id: string;
  title: string;
  category: string;
  before: { severity: Severity; occurrences: number; files: number };
  after: { severity: Severity; occurrences: number; files: number };
}

/** Item-by-item difference between an earlier run and the latest run; null when either run has no stored opportunity snapshot. */
interface RunDiff {
  code_changed: boolean | null;
  engine_changed: boolean | null;
  resolved: RunDiffItem[];
  introduced: RunDiffItem[];
  changed: RunDiffChanged[];
}

export function diffRuns(baseline: SuccessfulRun, current: SuccessfulRun): RunDiff | null {
  if (!baseline.opportunities || !current.opportunities) return null;
  const beforeById = new Map<string, RunOpportunitySummary>(baseline.opportunities.map((o) => [o.id, o]));
  const afterById = new Map<string, RunOpportunitySummary>(current.opportunities.map((o) => [o.id, o]));

  const resolved: RunDiffItem[] = [];
  const introduced: RunDiffItem[] = [];
  const changed: RunDiffChanged[] = [];

  for (const prev of baseline.opportunities) {
    const next = afterById.get(prev.id);
    if (!next) {
      resolved.push(prev);
    } else if (prev.severity !== next.severity || prev.occurrences !== next.occurrences || prev.files !== next.files) {
      changed.push({
        id: next.id,
        title: next.title,
        category: next.category,
        before: { severity: prev.severity, occurrences: prev.occurrences, files: prev.files },
        after: { severity: next.severity, occurrences: next.occurrences, files: next.files },
      });
    }
  }
  for (const next of current.opportunities) {
    if (!beforeById.has(next.id)) introduced.push(next);
  }

  return {
    code_changed: baseline.commit && current.commit ? baseline.commit !== current.commit : null,
    engine_changed: baseline.engineVersion && current.engineVersion ? baseline.engineVersion !== current.engineVersion : null,
    resolved,
    introduced,
    changed,
  };
}

/** The timeline of a project, or null before its first analysis. */
export async function timelineOf(state: ServerState): Promise<Timeline | null> {
  if (!state.isInitialized()) return null;
  const outcomes = await outcomesOf(state.getProjectPath());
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

  /** GET /api/v1/timeline/months: what each month left the project at and verified, newest first. */
  app.get('/api/v1/timeline/months', { preHandler: [authMiddleware] }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    return reply.send({ data: timeline.months, total: timeline.months.length });
  });

  /** GET /api/v1/timeline/events: newest first, paginated; of one type when asked, and how many there are of each. */
  app.get<{ Querystring: { type?: TimelineEventType; limit?: number; offset?: number } }>('/api/v1/timeline/events', {
    preHandler: [authMiddleware],
    schema: {
      querystring: {
        type: 'object', additionalProperties: false,
        properties: { type: { type: 'string', enum: TIMELINE_EVENT_TYPES, description: 'Only the events of this type.' }, ...page(50, 200) },
      },
    },
  }, async (request, reply) => {
    const timeline = await timelineOf(await projectState(request));
    if (!timeline) return sendNoAnalysis(reply);
    const limit = request.query.limit ?? 50;
    const offset = request.query.offset ?? 0;
    const { type } = request.query;
    const events = type ? timeline.events.filter((e) => e.type === type) : timeline.events;
    const byType = Object.fromEntries(TIMELINE_EVENT_TYPES.map((t) => [t, timeline.events.filter((e) => e.type === t).length]));
    return reply.send({ data: events.slice(offset, offset + limit), total: events.length, limit, offset, by_type: byType });
  });

  /**
   * GET /api/v1/analysis/compare
   *
   * The latest successful run of the project against an earlier successful
   * one: how many findings and opportunities each had, and the difference.
   * Counts only: runs keep no list of what they found, so which opportunity
   * was fixed or came back is told by the outcomes, not here.
   *
   * Query params:
   * - baseline (optional): the ID of the run to compare against (default: the previous successful run)
   */
  app.get<{ Querystring: { baseline?: string } }>(
    '/api/v1/analysis/compare',
    { preHandler: [authMiddleware], schema: { querystring: { type: 'object', properties: { baseline: { type: 'string', minLength: 1, maxLength: 100, description: 'The earlier analysis, by its id: the one before the latest when not given' } } } } },
    async (request, reply) => {
      const state = await projectState(request);
      if (!state.isInitialized()) {
        return sendNoAnalysis(reply);
      }

      // Oldest first; a failed run found nothing, so it is neither side of a comparison
      const runs = state.getAnalysisHistory().filter((r) => r.status === 'success');
      const current = runs.at(-1);
      if (!current) {
        return sendNoAnalysis(reply);
      }
      const counts = (r: typeof current): RunCounts => ({
        run_id: r.id,
        finding_count: r.findingCount,
        opportunity_count: r.opportunityCount,
        analyzed_at: r.startedAt,
        ...(r.commit ? { commit: r.commit } : {}),
        ...(r.engineVersion ? { engine_version: r.engineVersion } : {}),
      });

      const baseline = request.query.baseline ? runs.find((r) => r.id === request.query.baseline) : runs.at(-2);
      if (request.query.baseline && (!baseline || baseline.id === current.id)) {
        return reply.status(400).send({
          error: 'Bad request',
          message: baseline ? 'The baseline is the latest run itself: choose an earlier one.' : 'No successful run of this project has that ID.',
        });
      }
      if (!baseline) {
        return reply.status(200).send({
          data: {
            comparison: null,
            is_first_run: true,
            current: counts(current),
          },
        });
      }

      const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
      const comparison: ComparisonResult = {
        finding_delta: current.findingCount - baseline.findingCount,
        opportunity_delta: current.opportunityCount - baseline.opportunityCount,
        summary: '',
      };
      comparison.summary =
        `Findings ${baseline.findingCount} → ${current.findingCount} (${signed(comparison.finding_delta)}), ` +
        `opportunities ${baseline.opportunityCount} → ${current.opportunityCount} (${signed(comparison.opportunity_delta)}).`;

      const diff = diffRuns(baseline, current);

      return reply.status(200).send({
        data: { comparison, is_first_run: false, current: counts(current), baseline: counts(baseline), diff },
      });
    },
  );
}
