/**
 * The project's timeline, built only from what was recorded: the analysis
 * history (each run's health score and findings per dimension, stored when
 * the run completed) and the outcomes ledger (fixes verified, progress,
 * regressions and findings no longer detected, appended during the run that
 * observed them). Nothing is estimated.
 */

import { coverageReport, dimensionScore, HEALTH_DIMENSIONS, sameHealthScale, storedCoverage, type CoverageReport } from '@recurrsive/engine';
import { outcomeCounts, type Outcome } from '@recurrsive/opportunities';
import type { AnalysisHistoryEntry, SuccessfulRun } from './state.js';
import { inTextOrder } from '@recurrsive/core';

/** An outcome as stored in the ledger: what the reconciliation recorded, and the project it was recorded for. */
export type StoredOutcome = Outcome & { project?: string };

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
  overall_health: number;
  finding_count: number;
  /** Open opportunities after the run. */
  opportunity_count: number;
  /** Per dimension, from the run's recorded finding counts; a score of null where none of its rules ran. */
  maturity_scores: Array<{ dimension: string; score: number | null; findings: number }>;
  /** What the run checked. */
  coverage: CoverageReport;
  /** Its health is on the latest analysis's scale (false: scored before the size of the code was counted, so not comparable with it). */
  same_scale: boolean;
  changes: RunChanges;
}

export interface TrendSeries {
  dimension: string;
  /**
   * `complete`: every rule ran in that analysis (null: not recorded); a point from fewer rules is not like for like.
   * `same_scale`: the point is on the latest analysis's scale (false: scored before the size of the code was counted).
   */
  data_points: Array<{ timestamp: string; value: number; complete: boolean | null; same_scale: boolean }>;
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
  const runs = [...history].sort((a, b) => inTextOrder(a.startedAt, b.startedAt));
  const recorded = outcomes.filter((o): o is StoredOutcome & { kind: Exclude<StoredOutcome['kind'], 'new'> } => o.kind !== 'new');
  const snapshots: TimelineSnapshot[] = [];
  const events: TimelineEvent[] = [];
  // The scale every score is read against: the latest successful analysis's
  const latestLines = runs.filter((r): r is SuccessfulRun => r.status === 'success').at(-1)?.coverage?.productLines;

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
    // A run stored before coverage was recorded is scored as it was then; its report says it was not recorded
    const coverage = storedCoverage(run.coverage);
    snapshots.push({
      id: run.id,
      timestamp: run.completedAt,
      duration_ms: run.durationMs,
      overall_health: run.healthScore,
      finding_count: run.findingCount,
      opportunity_count: run.opportunityCount,
      maturity_scores: HEALTH_DIMENSIONS.map((d) => ({ dimension: d, score: coverage.dimensions[d].run > 0 ? dimensionScore(counts[d] ?? 0, coverage.productLines) : null, findings: counts[d] ?? 0 })),
      coverage: coverageReport(run.coverage),
      same_scale: sameHealthScale(run.coverage?.productLines, latestLines),
      changes,
    });

    const parts = [plural(run.findingCount, 'finding'), `${run.opportunityCount} open ${run.opportunityCount === 1 ? 'opportunity' : 'opportunities'}`, `health ${run.healthScore}`];
    events.push({
      id: run.id, type: 'analysis', timestamp: run.completedAt, title: 'Analysis completed',
      description: `${parts.join(', ')}; took ${(run.durationMs / 1000).toFixed(1)} s.`,
      metadata: { finding_count: run.findingCount, opportunity_count: run.opportunityCount, health_score: run.healthScore, duration_ms: run.durationMs, ...changes },
    });
    for (const o of during) {
      const e = OUTCOME_EVENT[o.kind];
      const title = titleOf(o.opportunityId) ?? o.ruleId;
      events.push({
        id: `${run.id}:${o.opportunityId}:${o.kind}`, type: e.type, timestamp: o.at, title: `${e.title}: ${title}`,
        // The counts as every surface says them: what was fixed is told apart from what a suppression took out
        description: `${outcomeCounts(o)}.`,
        metadata: { opportunity_id: o.opportunityId, rule_id: o.ruleId, before: o.before, after: o.after, ...(o.suppressed ? { suppressed: o.suppressed } : {}) },
      });
    }
  }

  const trends: TrendSeries[] = [];
  const point = (s: TimelineSnapshot, value: number) => ({ timestamp: s.timestamp, value, complete: s.coverage.complete, same_scale: s.same_scale });
  const health = snapshots.map((s) => point(s, s.overall_health));
  if (snapshots.length > 0) {
    trends.push({ dimension: 'overall_health', data_points: health });
    for (const d of HEALTH_DIMENSIONS) {
      // A run that did not measure the dimension has no point on its line
      trends.push({
        dimension: d,
        data_points: snapshots.flatMap((s) => {
          const score = s.maturity_scores.find((m) => m.dimension === d)!.score;
          return score === null ? [] : [point(s, score)];
        }),
      });
    }
  }

  events.sort((a, b) => inTextOrder(b.timestamp, a.timestamp) || inTextOrder(a.id, b.id));
  return { snapshots, trends, events };
}
