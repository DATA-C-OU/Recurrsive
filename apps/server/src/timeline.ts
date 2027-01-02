/**
 * The project's timeline, built only from what was recorded: the analysis
 * history (each run's health score and findings per dimension, stored when
 * the run completed) and the outcomes ledger (fixes verified, progress,
 * opportunities that grew, regressions, findings no longer detected and
 * counts that moved with no change to the code, appended during the run
 * that observed them). Nothing is estimated.
 */

import { coverageReport, dimensionScore, HEALTH_DIMENSIONS, sameHealthScale, storedCoverage, type CoverageReport } from '#engine';
import { CLOSED_STATUSES, outcomeCounts, outcomesTogether, ruleOf, type Outcome, type RecountCause } from '#opportunities';
import type { AnalysisHistoryEntry, SuccessfulRun } from './state.js';
import { formatRunTime, inTextOrder, plural, type Opportunity } from '#core';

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
  /** Of that time, what the model's explanations took, when the run asked for them and recorded it. */
  model_ms?: number;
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

/** What can happen to a project over time, what a person looks for first. */
export const TIMELINE_EVENT_TYPES = ['fix_verified', 'regression', 'progress', 'grew', 'no_longer_detected', 'recounted', 'analysis', 'analysis_failed'] as const;
export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[number];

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

/** What became of one opportunity between two analyses, in the timeline's words; `new` is one that was first reported after the earlier of them. */
export interface ChangeSince extends Omit<TimelineEvent, 'type' | 'metadata'> {
  type: TimelineEventType | 'new';
  /** `suppressed`: of what left the count, how many a suppression in the repository took out. `cause`: why a count moved that shows no change to the code. */
  metadata: { opportunity_id: string; rule_id: string; before: number; after: number; suppressed?: number; cause?: RecountCause };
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

/** An outcome as it is said, wherever it is: what happened, to what, and its counts. */
function eventOf(o: Verified, by: string, title: string | undefined): ChangeSince & { type: TimelineEventType } {
  const e = OUTCOME_EVENT[o.kind];
  return {
    id: `${by}:${o.opportunityId}:${o.kind}`, type: e.type, timestamp: o.at, title: `${e.title}: ${title ?? o.ruleId}`,
    // The counts as every surface says them: what was fixed is told apart from what a suppression took out
    description: `${outcomeCounts(o)}.`,
    metadata: { opportunity_id: o.opportunityId, rule_id: o.ruleId, before: o.before, after: o.after, ...(o.suppressed ? { suppressed: o.suppressed } : {}), ...(o.cause ? { cause: o.cause } : {}) },
  };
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
      ...(run.explanations?.duration_ms === undefined ? {} : { model_ms: run.explanations.duration_ms }),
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
  for (const o of recorded) events.push(eventOf(o, observedBy.get(o) ?? o.at, titleOf(o.opportunityId)));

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
  return { snapshots, trends, months: monthsOf(kept, recorded), events: sameSaidOnce(events) };
}

/** What a person looks for first, of what changed. */
const CHANGES_IN_ORDER: ReadonlyArray<ChangeSince['type']> = ['fix_verified', 'regression', 'new', 'grew', 'progress', 'no_longer_detected', 'recounted'];

/**
 * What changed since an earlier analysis, whichever it is: what each one
 * after it saw of the one before, added up for each opportunity, and the open
 * ones first reported since. It is read from what the timeline shows, so the
 * two never say different things; null when the ledger no longer goes back
 * that far.
 */
export function changesSince(
  baseline: Pick<SuccessfulRun, 'completedAt'>,
  ledger: { outcomes: readonly Outcome[]; full: boolean },
  opportunities: ReadonlyArray<Pick<Opportunity, 'id' | 'title' | 'status' | 'created_at' | 'locations' | 'tags' | 'reasoning'>>,
): ChangeSince[] | null {
  if (ledger.full && (ledger.outcomes[0]?.at ?? '') > baseline.completedAt) return null;
  const known = new Map(opportunities.map((o) => [o.id, o]));
  const reportedSince = (id: string): boolean => (known.get(id)?.created_at ?? '') > baseline.completedAt;
  const moved = outcomesTogether(ledger.outcomes.filter((o) => o.at > baseline.completedAt && !reportedSince(o.opportunityId)))
    .filter((o): o is Verified => o.kind !== 'new').map((o): ChangeSince => eventOf(o, o.opportunityId, known.get(o.opportunityId)?.title));
  const added = opportunities.filter((o) => reportedSince(o.id) && !CLOSED_STATUSES.has(o.status)).map((o): ChangeSince => ({
    id: `${o.id}:new`, type: 'new', timestamp: o.created_at, title: `New: ${o.title}`, description: `${plural(o.locations.length, 'occurrence')}.`,
    metadata: { opportunity_id: o.id, rule_id: ruleOf(o), before: 0, after: o.locations.length },
  }));
  return [...moved, ...added].sort((a, b) => CHANGES_IN_ORDER.indexOf(a.type) - CHANGES_IN_ORDER.indexOf(b.type) || inTextOrder(a.title, b.title));
}

/** What an analysis event says it found: the numbers two analyses share when the later one found the same. */
const foundOf = (e: TimelineEvent): string => `${String(e.metadata['finding_count'])}|${String(e.metadata['opportunity_count'])}|${String(e.metadata['health_score'])}`;
const CHANGES = Object.keys(noChanges()) as Array<keyof RunChanges>;
const recordedAChange = (e: TimelineEvent): boolean => CHANGES.some((c) => Number(e.metadata[c] ?? 0) > 0);

/**
 * Analyses that found what the one before them found are said once. A project analyzed at every push records
 * dozens between two that matter ("Analysis completed: 9 findings, 2 open opportunities, health 98", seventeen
 * times in an afternoon), and what did happen is pages down. A run of them, newest first with no other event
 * between, becomes one event: how many, what each found, and since when (`metadata.since`, the first of them).
 * An analysis that recorded an outcome can only be the first of a run, so what it verified reads after the run it
 * began. Every analysis stays in the snapshots.
 *
 * @param events - Newest first.
 */
function sameSaidOnce(events: readonly TimelineEvent[]): TimelineEvent[] {
  const said: TimelineEvent[] = [];
  for (let i = 0; i < events.length; i++) {
    const newest = events[i]!;
    let last = i;
    if (newest.type === 'analysis' && !recordedAChange(newest)) {
      while (events[last + 1]?.type === 'analysis' && foundOf(events[last + 1]!) === foundOf(newest)) {
        last++;
        if (recordedAChange(events[last]!)) break;
      }
    }
    if (last === i) {
      said.push(newest);
      continue;
    }
    const first = events[last]!;
    const { finding_count, opportunity_count, health_score } = newest.metadata;
    said.push({
      id: newest.id, type: 'analysis', timestamp: newest.timestamp,
      title: `${plural(last - i + 1, 'analysis', 'analyses')}, the same each time`,
      // What each found, without the time each took: the first sentence of any of them
      description: `${newest.description.split(';')[0]!}.`,
      metadata: { finding_count, opportunity_count, health_score, analyses: last - i + 1, since: first.timestamp, ...Object.fromEntries(CHANGES.map((c) => [c, Number(first.metadata[c] ?? 0)])) },
    });
    i = last;
  }
  return said;
}
