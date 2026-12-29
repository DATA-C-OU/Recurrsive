/**
 * The server's timeline of a project: one snapshot per completed
 * analysis, built from what each run recorded, and the events between them.
 *
 * - `get_timeline` — the recorded runs and recent events
 * - `compare_analyses` — what changed between two recorded runs
 */

import { z } from 'zod';
import { sameHealthScale } from '#engine';
import { apiGet, apiErrorResult } from '../api.js';
import type { RunChanges, Timeline, TimelineSnapshot } from '../server-types.js';
import { errorResult, jsonResult } from './result.js';
import { defineTool, ofProject, type Toolbox } from './define.js';
import { PRODUCT } from '#core';

function runSummary(snapshot: TimelineSnapshot, run: number) {
  return {
    run,
    id: snapshot.id,
    completed_at: snapshot.timestamp,
    overall_health: snapshot.overall_health,
    // Whether that health can be compared with the latest analysis's (false: scored before the size of the code was counted)
    health_on_latest_scale: snapshot.same_scale,
    finding_count: snapshot.finding_count,
    opportunity_count: snapshot.opportunity_count,
  };
}

/** What each kind of event counts as between two runs; analyses and their failures count as none. */
const OUTCOME_OF_EVENT = new Map<string, keyof RunChanges>([
  ['fix_verified', 'validated'], ['progress', 'progress'], ['grew', 'grown'], ['regression', 'regressed'], ['no_longer_detected', 'no_longer_detected'], ['recounted', 'recounted'],
]);

/**
 * Compare two runs of a timeline (1-based run numbers, oldest first).
 * Exported for the tool and its tests.
 */
export function compareRuns({ snapshots, events }: Pick<Timeline, 'snapshots' | 'events'>, baselineRun: number, targetRun: number) {
  const baseline = snapshots[baselineRun - 1]!;
  const target = snapshots[targetRun - 1]!;
  const outcomes: Required<RunChanges> = { validated: 0, progress: 0, grown: 0, regressed: 0, no_longer_detected: 0, recounted: 0 };
  // From the events and not the runs between: of older runs one a week is kept, and what another verified counts all the same
  for (const e of events) {
    const counted = OUTCOME_OF_EVENT.get(e.type);
    if (counted && e.timestamp > baseline.timestamp && e.timestamp <= target.timestamp) outcomes[counted]++;
  }
  // Scores on two scales (one run counted the size of the code, the other was scored before it was) have no difference to state
  const sameScale = sameHealthScale(baseline.coverage.product_lines, target.coverage.product_lines);
  const dimensions = target.maturity_scores.map((t) => {
    const b = baseline.maturity_scores.find((m) => m.dimension === t.dimension);
    return {
      dimension: t.dimension,
      baseline_score: b?.score ?? null,
      target_score: t.score,
      // A change compares two measurements: there is none when either run did not measure the dimension
      score_change: sameScale && b && b.score !== null && t.score !== null ? t.score - b.score : null,
      baseline_findings: b?.findings ?? null,
      target_findings: t.findings,
    };
  });
  return {
    baseline: runSummary(baseline, baselineRun),
    target: runSummary(target, targetRun),
    change: {
      overall_health: sameScale ? target.overall_health - baseline.overall_health : null,
      finding_count: target.finding_count - baseline.finding_count,
      opportunity_count: target.opportunity_count - baseline.opportunity_count,
    },
    dimensions,
    outcomes_recorded_after_baseline: outcomes,
    note: 'Changes are net differences between the totals the two runs recorded (null where a run predates the stored ' +
      'score, and for health where the two scores are on different scales: one run was scored before the size of the code was counted). Outcomes are what the runs after the baseline recorded: fixes verified, progress, regressions and ' +
      'findings no longer detected that are not counted as fixes (nobody was working on them, or their rule changed).',
  };
}

/** What can happen to a project over time, as the server's timeline types it. */
const EVENT_TYPES = ['fix_verified', 'regression', 'progress', 'grew', 'no_longer_detected', 'recounted', 'analysis', 'analysis_failed'] as const;

/**
 * Put the timeline tools in a box.
 *
 * @param box - Where they are put.
 */
export function registerTimelineTools(box: Toolbox): void {
  defineTool(
    box,
    'get_timeline',
    ofProject('viewer'),
    `Get the ${PRODUCT.name} server's timeline of a project: one snapshot per completed ` +
    'analysis on record (run number, health score, findings, open opportunities, score per dimension and the outcomes the run ' +
    'recorded; recent runs are all kept, of older ones the last of each week), the months (health and open opportunities at the end ' +
    'of each, fixes verified and regressions in it, median days from first report to verified fix) and the newest events (analyses, failures, fixes verified, progress, opportunities with more occurrences, regressions, findings no longer ' +
    'detected, counts that moved with no change to the code). Analyses that found the same, with nothing between them, are one event: ' +
    'its `metadata.analyses` says how many and `metadata.since` when the first was. Everything comes from what the runs recorded; nothing is estimated.',
    {
      last_runs: z.number().int().min(1).max(200).optional().describe('How many of the most recent runs to return (default 20)'),
      months: z.number().int().min(0).max(240).optional().describe('How many of the most recent months to return (default 12)'),
      events: z.number().int().min(0).max(200).optional().describe('How many of the newest events to return (default 20)'),
      event_type: z.enum(EVENT_TYPES).optional().describe('Only the events of this type: `fix_verified` for what was fixed, `regression` for what came back'),
    },
    async ({ last_runs, months, events, event_type }) => {
      try {
        const timeline = await apiGet<Timeline>('/api/v1/timeline');
        const runs = timeline.snapshots.map((s, i) => ({ run: i + 1, ...s }));
        const shownRuns = runs.slice(-(last_runs ?? 20));
        const asked = event_type ? timeline.events.filter((e) => e.type === event_type) : timeline.events;
        const shownEvents = asked.slice(0, events ?? 20);
        return jsonResult({
          runs_on_record: runs.length,
          runs_shown: shownRuns.length,
          snapshots: shownRuns,
          total_months: timeline.months.length,
          months: timeline.months.slice(0, months ?? 12),
          events_shown: shownEvents.length,
          total_events: asked.length,
          events: shownEvents,
        });
      } catch (error) {
        return apiErrorResult(error, 'get the timeline');
      }
    },
    () => 'The history',
  );

  defineTool(
    box,
    'compare_analyses',
    ofProject('viewer'),
    `Compare two completed analyses recorded on the ${PRODUCT.name} server's timeline of a project: the net ` +
    'change in health score, findings, open opportunities and each dimension\'s score, and the outcomes recorded in ' +
    'between (fixes verified, progress, opportunities with more occurrences, regressions, counts that moved with no change to the code). Runs are numbered from 1 (the oldest on record) as in get_timeline; by ' +
    'default the latest run is compared with the one before it.',
    {
      baseline_run: z.number().int().min(1).optional().describe('Run number to compare from (default: the run before target_run)'),
      target_run: z.number().int().min(1).optional().describe('Run number to compare to (default: the latest run)'),
    },
    async ({ baseline_run, target_run }) => {
      try {
        const timeline = await apiGet<Timeline>('/api/v1/timeline');
        const count = timeline.snapshots.length;
        if (count < 2) {
          return errorResult(
            `Error: the ${PRODUCT.name} server has recorded ${count} completed ${count === 1 ? 'analysis' : 'analyses'} of this project; a comparison ` +
            'needs two. Analyze the project on the server again (dashboard: Analyze), then compare.',
          );
        }
        const target = target_run ?? count;
        const baseline = baseline_run ?? target - 1;
        if (target > count || baseline >= target) {
          return errorResult(
            `Error: cannot compare run ${baseline} with run ${target}. The server has recorded runs 1 to ${count} ` +
            '(oldest first); the baseline must come before the target.',
          );
        }
        return jsonResult(compareRuns(timeline, baseline, target));
      } catch (error) {
        return apiErrorResult(error, 'compare analysis runs');
      }
    },
    ({ baseline_run: before, target_run: after }) => (before && after ? `Analysis ${after} beside analysis ${before}` : 'The latest analysis beside the one before'),
  );
}
