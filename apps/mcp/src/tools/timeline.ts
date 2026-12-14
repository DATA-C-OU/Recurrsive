/**
 * @module @recurrsive/mcp/tools/timeline
 *
 * The Recurrsive server's timeline of the project RECURRSIVE_PROJECT names (or
 * of the server's only project): one snapshot per completed analysis, built from
 * what each run recorded, and the events between them. Server-backed: needs
 * RECURRSIVE_API_URL and credentials.
 *
 * - `get_timeline` — the recorded runs and recent events
 * - `compare_analysis_runs` — what changed between two recorded runs
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { sameHealthScale } from '@recurrsive/engine';
import { apiGet, apiErrorResult } from '../api.js';
import type { RunChanges, Timeline, TimelineSnapshot } from '../server-types.js';
import { errorResult, jsonResult } from './result.js';
import { defineTool } from './define.js';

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

/**
 * Compare two runs of a timeline (1-based run numbers, oldest first).
 * Exported for the tool and its tests.
 */
export function compareRuns(snapshots: readonly TimelineSnapshot[], baselineRun: number, targetRun: number) {
  const baseline = snapshots[baselineRun - 1]!;
  const target = snapshots[targetRun - 1]!;
  const outcomes: RunChanges = { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 };
  for (const s of snapshots.slice(baselineRun, targetRun)) {
    outcomes.validated += s.changes.validated;
    outcomes.progress += s.changes.progress;
    outcomes.regressed += s.changes.regressed;
    outcomes.no_longer_detected += s.changes.no_longer_detected;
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
      'score, and for health where the two scores are on different scales: one run was scored before the size of the code was counted). Outcomes are what the runs after the baseline recorded: rule-level validations, progress, regressions and ' +
      'findings no longer detected that are not counted as fixes (nobody was working on them, or their rule changed).',
  };
}

/**
 * Register the timeline tools on the MCP server.
 *
 * @param server - The MCP server instance.
 */
export function registerTimelineTools(server: McpServer): void {
  defineTool(
    server,
    'get_timeline',
    'Get the Recurrsive server\'s timeline of the project RECURRSIVE_PROJECT names (or of its only project): one snapshot per completed ' +
    'analysis (run number, health score, findings, open opportunities, score per dimension and the outcomes the run ' +
    'recorded) and the newest events (analyses, failures, rule-level validations, progress, regressions, findings no longer ' +
    'detected). Everything comes from what the runs recorded; nothing is estimated.',
    {
      last_runs: z.number().int().min(1).max(200).optional().describe('How many of the most recent runs to return (default 20)'),
      events: z.number().int().min(0).max(200).optional().describe('How many of the newest events to return (default 20)'),
    },
    async ({ last_runs, events }) => {
      try {
        const timeline = await apiGet<Timeline>('/api/v1/timeline');
        const runs = timeline.snapshots.map((s, i) => ({ run: i + 1, ...s }));
        const shownRuns = runs.slice(-(last_runs ?? 20));
        const shownEvents = timeline.events.slice(0, events ?? 20);
        return jsonResult({
          completed_analyses: runs.length,
          runs_shown: shownRuns.length,
          snapshots: shownRuns,
          events_shown: shownEvents.length,
          total_events: timeline.events.length,
          events: shownEvents,
        });
      } catch (error) {
        return apiErrorResult(error, 'get the timeline');
      }
    },
  );

  defineTool(

    server,
    'compare_analysis_runs',
    'Compare two completed analyses recorded on the Recurrsive server\'s timeline (of the project RECURRSIVE_PROJECT names, or its only project): the net ' +
    'change in health score, findings, open opportunities and each dimension\'s score, and the outcomes recorded in ' +
    'between (fixes verified, progress, regressions). Runs are numbered from 1 (oldest) as in get_timeline; by ' +
    'default the latest run is compared with the one before it.',
    {
      baseline_run: z.number().int().min(1).optional().describe('Run number to compare from (default: the run before target_run)'),
      target_run: z.number().int().min(1).optional().describe('Run number to compare to (default: the latest run)'),
    },
    async ({ baseline_run, target_run }) => {
      try {
        const { snapshots } = await apiGet<Timeline>('/api/v1/timeline');
        const count = snapshots.length;
        if (count < 2) {
          return errorResult(
            `Error: the Recurrsive server has recorded ${count} completed ${count === 1 ? 'analysis' : 'analyses'} of this project; a comparison ` +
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
        return jsonResult(compareRuns(snapshots, baseline, target));
      } catch (error) {
        return apiErrorResult(error, 'compare analysis runs');
      }
    },
  );
}
