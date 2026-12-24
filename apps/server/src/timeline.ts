/**
 * The project's timeline, built only from what was recorded: the analysis
 * history (each run's health score and findings per dimension, stored when
 * the run completed) and the outcomes ledger (fixes verified, progress,
 * opportunities that grew, regressions, findings no longer detected and
 * counts that moved with no change to the code, appended during the run
 * that observed them). Nothing is estimated.
 */

import { coverageReport, dimensionScore, HEALTH_DIMENSIONS, sameHealthScale, storedCoverage, type CoverageReport } from '@recurrsive/engine';
import { outcomeCounts, type Outcome } from '@recurrsive/opportunities';
import type { AnalysisHistoryEntry, SuccessfulRun } from './state.js';
import { formatRunTime, inTextOrder, plural } from '@recurrsive/core';

export interface RunChanges {
  /** Tracked opportunities whose findings are gone: fixes verified by this run. */
  validated: number;
  /** Opportunities with fewer findings than before: tracked, or the code of every file that has fewer changed. */
  progress: number;
  /** Open opportunities with more findings than before, by the same rule and engine. */
  grown: number;
  /** Verified fixes whose findings came back. */
  regressed: number;
  /** Untracked opportunities whose findings are gone (not counted as fixes). */
  no_longer_detected: number;
  /** Opportunities counted differently with no change to the code to show for it (the rule or the engine changed, a suppression, code nobody touched). */
  recounted: number;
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

export type TimelineEventType = 'analysis' | 'analysis_failed' | 'fix_verified' | 'progress' | 'grew' | 'regression' | 'no_longer_detected' | 'recounted';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  timestamp: string;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
}

/** One month (UTC) of a project: where its last analysis left it, and what was verified in it. */
export interface TimelineMonth {
  /** `2026-12`. */
  month: string;
  /** At the month's last completed analysis; null in a month without one. */
  overall_health: number | null;
  opportunity_count: number | null;
  /** Of that analysis: every rule ran (null: not recorded, or no analysis), and its health is on the latest one's scale. */
  complete: boolean | null;
  same_scale: boolean;
  /** What the month's analyses verified, from the ledger, whichever of them are still kept. */
  changes: RunChanges;
  /** Of the fixes verified in the month, the median number of days since the opportunity was first reported; null when none says. */
  days_to_fix: number | null;
  /** Another version of the engine analyzed the project than before: part of what changed may be the rules, not the code. */
  engine_changed: boolean;
}

export interface Timeline {
  /** Successful runs, oldest first. */
  snapshots: TimelineSnapshot[];
  trends: TrendSeries[];
  /** From the first month something was recorded in to the last, newest first. */
  months: TimelineMonth[];
  /** Newest first. */
  events: TimelineEvent[];
}

type Verified = Outcome & { kind: Exclude<Outcome['kind'], 'new'> };

const OUTCOME_EVENT: Record<Verified['kind'], { type: TimelineEventType; title: string; change: keyof RunChanges }> = {
  validated: { type: 'fix_verified', title: 'Fix verified', change: 'validated' },
  progress: { type: 'progress', title: 'Progress', change: 'progress' },
  grown: { type: 'grew', title: 'More occurrences', change: 'grown' },
  recounted: { type: 'recounted', title: 'Counted differently', change: 'recounted' },
  regressed: { type: 'regression', title: 'Regression', change: 'regressed' },
  resolved_untracked: { type: 'no_longer_detected', title: 'No longer detected', change: 'no_longer_detected' },
  suppressed: { type: 'no_longer_detected', title: 'Suppressed in the repository', change: 'no_longer_detected' },
};

const noChanges = (): RunChanges => ({ validated: 0, progress: 0, grown: 0, regressed: 0, no_longer_detected: 0, recounted: 0 });

/** Every month from the first to the last, both included. */
function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  for (let [year, month] = first.split('-').map(Number) as [number, number]; months.length === 0 || months.at(-1)! < last; month === 12 ? (year++, month = 1) : month++) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return months;
}

/** The value in the middle, or halfway between the two that are; null of none. */
function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * The months of a project, newest first. What was verified is read from the
 * ledger and not from the runs: of the older runs one a week is kept, and a
 * fix verified by another counts all the same.
 */
function monthsOf(runs: ReadonlyArray<{ run: SuccessfulRun; snapshot: TimelineSnapshot }>, verified: readonly Verified[]): TimelineMonth[] {
  const monthOf = (at: string): string => at.slice(0, 7);
  const recorded = [...runs.map((r) => monthOf(r.run.completedAt)), ...verified.map((o) => monthOf(o.at))].sort(inTextOrder);
  if (recorded.length === 0) return [];
  let engine: string | undefined;
  return monthsBetween(recorded[0]!, recorded.at(-1)!).map((month): TimelineMonth => {
    const within = runs.filter((r) => monthOf(r.run.completedAt) === month);
    const engines = within.flatMap((r) => r.run.engineVersion ?? []);
    const engine_changed = engines.some((version, i) => version !== (i === 0 ? engine ?? version : engines[i - 1]));
    engine = engines.at(-1) ?? engine;
    const last = within.at(-1)?.snapshot;
    const changes = noChanges();
    const fixes: number[] = [];
    for (const o of verified) {
      if (monthOf(o.at) !== month) continue;
      changes[OUTCOME_EVENT[o.kind].change]++;
      if (o.kind === 'validated' && o.since !== undefined) fixes.push((Date.parse(o.at) - Date.parse(o.since)) / 86_400_000);
    }
    const days = median(fixes);
    return {
      month, overall_health: last?.overall_health ?? null, opportunity_count: last?.opportunity_count ?? null, complete: last?.coverage.complete ?? null, same_scale: last?.same_scale ?? true,
      changes, days_to_fix: days === null ? null : Math.round(days * 10) / 10, engine_changed,
    };
  }).reverse();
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
  outcomes: readonly Outcome[],
  titleOf: (opportunityId: string) => string | undefined,
): Timeline {
  const runs = [...history].sort((a, b) => inTextOrder(a.startedAt, b.startedAt));
  const recorded = outcomes.filter((o): o is Verified => o.kind !== 'new');
  /** The run that observed each outcome, where it is still kept. */
  const observedBy = new Map<Verified, string>();
  const kept: Array<{ run: SuccessfulRun; snapshot: TimelineSnapshot }> = [];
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
    const changes = noChanges();
    for (const o of during) {
      changes[OUTCOME_EVENT[o.kind].change]++;
      observedBy.set(o, run.id);
    }

    const counts = run.dimensionCounts;
    // A run stored before coverage was recorded is scored as it was then; its report says it was not recorded
    const coverage = storedCoverage(run.coverage);
    const snapshot: TimelineSnapshot = {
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
    };
    snapshots.push(snapshot);
    kept.push({ run, snapshot });

    const parts = [plural(run.findingCount, 'finding'), plural(run.opportunityCount, 'open opportunity', 'open opportunities'), `health ${run.healthScore}`];
    events.push({
      id: run.id, type: 'analysis', timestamp: run.completedAt, title: 'Analysis completed',
      description: `${parts.join(', ')}; took ${formatRunTime(run)}.`,
      metadata: { finding_count: run.findingCount, opportunity_count: run.opportunityCount, health_score: run.healthScore, duration_ms: run.durationMs, ...changes },
    });
  }
  for (const o of recorded) {
    const e = OUTCOME_EVENT[o.kind];
    events.push({
      id: `${observedBy.get(o) ?? o.at}:${o.opportunityId}:${o.kind}`, type: e.type, timestamp: o.at, title: `${e.title}: ${titleOf(o.opportunityId) ?? o.ruleId}`,
      // The counts as every surface says them: what was fixed is told apart from what a suppression took out
      description: `${outcomeCounts(o)}.`,
      metadata: { opportunity_id: o.opportunityId, rule_id: o.ruleId, before: o.before, after: o.after, ...(o.suppressed ? { suppressed: o.suppressed } : {}), ...(o.cause ? { cause: o.cause } : {}) },
    });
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
  return { snapshots, trends, months: monthsOf(kept, recorded), events };
}
