/**
 * The project's timeline, built only from what was recorded: the analysis
 * history (each run's health score and findings per dimension, stored when
 * the run completed) and the outcomes ledger (fixes verified, progress,
 * regressions and findings no longer detected, appended during the run that
 * observed them). Nothing is estimated; a run recorded before scores were
 * stored has no score rather than an invented one.
 */

import { dimensionScore, HEALTH_DIMENSIONS } from '@recurrsive/engine';
import type { AnalysisHistoryEntry } from './state.js';

/** An outcome as stored in the ledger. */
export interface StoredOutcome {
  opportunityId: string;
  ruleId: string;
  kind: 'validated' | 'progress' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';
  before: number;
  after: number;
  at: string;
  project?: string;
}

export interface RunChanges {
  /** Tracked opportunities whose findings are gone: fixes verified by this run. */
  validated: number;
  /** Tracked opportunities with fewer findings than before. */
  progress: number;
  /** Verified fixes whose findings came back. */
  regressed: number;
  /** Untracked opportunities whose findings are gone (not counted as fixes). */
  no_longer_detected: number;
}

export interface TimelineSnapshot {
  /** The analysis run. */
  id: string;
  timestamp: string;
  duration_ms: number;
  /** Null for runs recorded before the score was stored. */
  overall_health: number | null;
  finding_count: number;
  /** Open opportunities after the run. */
  opportunity_count: number;
  /** Per dimension, from the run's recorded finding counts; empty when not recorded. */
  maturity_scores: Array<{ dimension: string; score: number; findings: number }>;
  changes: RunChanges;
}

export interface TrendSeries {
  dimension: string;
  data_points: Array<{ timestamp: string; value: number }>;
}

export type TimelineEventType = 'analysis' | 'analysis_failed' | 'fix_verified' | 'progress' | 'regression' | 'no_longer_detected';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  timestamp: string;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
}

export interface Timeline {
  /** Successful runs, oldest first. */
  snapshots: TimelineSnapshot[];
  trends: TrendSeries[];
  /** Newest first. */
  events: TimelineEvent[];
}

const OUTCOME_EVENT: Record<Exclude<StoredOutcome['kind'], 'new'>, { type: TimelineEventType; title: string; change: keyof RunChanges }> = {
  validated: { type: 'fix_verified', title: 'Fix verified', change: 'validated' },
  progress: { type: 'progress', title: 'Progress', change: 'progress' },
  regressed: { type: 'regression', title: 'Regression', change: 'regressed' },
  resolved_untracked: { type: 'no_longer_detected', title: 'No longer detected', change: 'no_longer_detected' },
  suppressed: { type: 'no_longer_detected', title: 'Suppressed in the repository', change: 'no_longer_detected' },
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Build the timeline of one project.
 *
 * @param history - The project's analysis history.
 * @param outcomes - Outcomes of this project (any order).
 * @param titleOf - The title of an opportunity, when it is still known.
 */
export function buildTimeline(
  history: readonly AnalysisHistoryEntry[],
  outcomes: readonly StoredOutcome[],
  titleOf: (opportunityId: string) => string | undefined,
): Timeline {
  const runs = [...history].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const recorded = outcomes.filter((o): o is StoredOutcome & { kind: Exclude<StoredOutcome['kind'], 'new'> } => o.kind !== 'new');
  const snapshots: TimelineSnapshot[] = [];
  const events: TimelineEvent[] = [];

  for (const run of runs) {
    if (run.status !== 'success') {
      events.push({
        id: run.id, type: 'analysis_failed', timestamp: run.completedAt, title: 'Analysis failed',
        description: run.error ?? 'The analysis did not complete.', metadata: { duration_ms: run.durationMs },
      });
      continue;
    }
    // Outcomes are appended while the run that observed them is in progress
    const during = recorded.filter((o) => o.at >= run.startedAt && o.at <= run.completedAt);
    const changes: RunChanges = { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 };
    for (const o of during) changes[OUTCOME_EVENT[o.kind].change]++;

    const counts = run.dimensionCounts;
    snapshots.push({
      id: run.id,
      timestamp: run.completedAt,
      duration_ms: run.durationMs,
      overall_health: typeof run.healthScore === 'number' ? run.healthScore : null,
      finding_count: run.findingCount,
      opportunity_count: run.opportunityCount,
      maturity_scores: counts
        ? HEALTH_DIMENSIONS.map((d) => ({ dimension: d, score: dimensionScore(counts[d] ?? 0), findings: counts[d] ?? 0 }))
        : [],
      changes,
    });

    const parts = [plural(run.findingCount, 'finding'), `${run.opportunityCount} open ${run.opportunityCount === 1 ? 'opportunity' : 'opportunities'}`];
    if (typeof run.healthScore === 'number') parts.push(`health ${run.healthScore}`);
    events.push({
      id: run.id, type: 'analysis', timestamp: run.completedAt, title: 'Analysis completed',
      description: `${parts.join(', ')}; took ${(run.durationMs / 1000).toFixed(1)} s.`,
      metadata: { finding_count: run.findingCount, opportunity_count: run.opportunityCount, health_score: run.healthScore ?? null, duration_ms: run.durationMs, ...changes },
    });
    for (const o of during) {
      const e = OUTCOME_EVENT[o.kind];
      const title = titleOf(o.opportunityId) ?? o.ruleId;
      events.push({
        id: `${run.id}:${o.opportunityId}:${o.kind}`, type: e.type, timestamp: o.at, title: `${e.title}: ${title}`,
        description: `${plural(o.before, 'finding')} before, ${o.after} after.`,
        metadata: { opportunity_id: o.opportunityId, rule_id: o.ruleId, before: o.before, after: o.after },
      });
    }
  }

  const trends: TrendSeries[] = [];
  const health = snapshots.flatMap((s) => (s.overall_health === null ? [] : [{ timestamp: s.timestamp, value: s.overall_health }]));
  if (health.length > 0) trends.push({ dimension: 'overall_health', data_points: health });
  const withDimensions = snapshots.filter((s) => s.maturity_scores.length > 0);
  if (withDimensions.length > 0) {
    for (const d of HEALTH_DIMENSIONS) {
      trends.push({
        dimension: d,
        data_points: withDimensions.map((s) => ({ timestamp: s.timestamp, value: s.maturity_scores.find((m) => m.dimension === d)?.score ?? 100 })),
      });
    }
  }

  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp) || a.id.localeCompare(b.id));
  return { snapshots, trends, events };
}
