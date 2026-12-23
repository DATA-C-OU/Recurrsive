/**
 * @module @recurrsive/cli/commands/comparisons
 *
 * `recurrsive comparisons` — compare the server's analysis runs.
 *
 * Server endpoints:
 * - `GET /api/v1/analysis/history`  — runs, newest first
 * - `GET /api/v1/analysis/compare`  — latest run vs a baseline run
 *   (`?baseline=<0-based index, oldest first>`; default: the previous run)
 *
 * The server compares finding/opportunity counts of the two runs, so the
 * output shows count changes, not which individual findings changed.
 *
 * @packageDocumentation
 */

import { formatRunTime, plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, error, dim, table, green, red } from '../output/terminal.js';

/** `GET /api/v1/analysis/history` item. */
interface AnalysisRun {
  id: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  /** What the model's part of the run did, with how long it took. */
  explanations?: { duration_ms?: number };
  findingCount: number;
  opportunityCount: number;
  includeReasoning: boolean;
  status: 'success' | 'error' | string;
  error: string | null;
}

interface RunCounts {
  run_id: string;
  finding_count: number;
  opportunity_count: number;
  analyzed_at: string;
}

/** `GET /api/v1/analysis/compare` data. */
interface CompareResult {
  /** null when the project has one successful run only. */
  comparison: { finding_delta: number; opportunity_delta: number; summary: string } | null;
  is_first_run: boolean;
  current: RunCounts;
  baseline?: RunCounts;
}

function delta(n: number): string {
  if (n > 0) return red(`+${n}`);
  if (n < 0) return green(String(n));
  return dim('±0');
}

/** Register the `comparisons` command on the Commander program. */
export function registerComparisonsCommand(program: Command): void {
  const comparisons = program
    .command('comparisons')
    .description('Compare the server\'s analysis runs');

  // ── comparisons list ───────────────────────────────────────────────
  comparisons
    .command('list')
    .description('List the server\'s analysis runs (run 1 is the oldest)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let runs: AnalysisRun[];
      try {
        runs = await apiGet<AnalysisRun[]>('/api/v1/analysis/history');
      } catch (err) {
        reportApiError('Could not list analysis runs', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(runs, null, 2));
        return;
      }
      header('Analysis Runs');
      if (runs.length === 0) {
        info('The server has no analysis runs yet.');
        return;
      }
      console.log(table(
        ['Run', 'Started', 'Status', 'Findings', 'Opportunities', 'Duration'],
        runs.map((r, i) => [
          String(runs.length - i),
          dim(r.startedAt),
          r.status === 'success' ? r.status : red(r.status),
          String(r.findingCount),
          String(r.opportunityCount),
          formatRunTime(r),
        ]),
      ));
      console.log('');
      info(dim(`${plural(runs.length, 'run')} · compare with \`recurrsive comparisons diff --baseline <run>\``));
    });

  // ── comparisons diff ───────────────────────────────────────────────
  comparisons
    .command('diff')
    .description('Compare the latest successful run with an earlier successful one (default: the previous)')
    .option('--baseline <run>', 'Baseline run number as shown by `comparisons list`')
    .option('--json', 'Output as JSON')
    .action(async (opts: { baseline?: string; json?: boolean }) => {
      let result: CompareResult;
      let runs: AnalysisRun[] = [];
      try {
        // Run numbers are the list's (1 = oldest); the server names a run by its ID
        runs = await apiGet<AnalysisRun[]>('/api/v1/analysis/history');
        let query = '';
        if (opts.baseline !== undefined) {
          const run = parseInt(opts.baseline, 10);
          const chosen = Number.isInteger(run) && run >= 1 ? runs[runs.length - run] : undefined;
          if (!chosen) {
            error(`--baseline must be a run number from \`comparisons list\` (1 = oldest, ${runs.length} = newest).`);
            process.exitCode = 1;
            return;
          }
          if (chosen.status !== 'success') {
            error(`Run ${run} failed, so it found nothing to compare with. Choose a successful run.`);
            process.exitCode = 1;
            return;
          }
          query = `?baseline=${encodeURIComponent(chosen.id)}`;
        }
        result = await apiGet<CompareResult>(`/api/v1/analysis/compare${query}`);
      } catch (err) {
        reportApiError('Could not compare runs', err);
        return;
      }
      const numberOf = (id: string): string => {
        const i = runs.findIndex((r) => r.id === id);
        return i < 0 ? '?' : String(runs.length - i);
      };
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      header('Run Comparison');
      if (!result.comparison || !result.baseline) {
        info(`Only one successful run so far: ${plural(result.current.finding_count, 'finding')}, ${plural(result.current.opportunity_count, 'opportunity', 'opportunities')} (${dim(result.current.analyzed_at)}).`);
        return;
      }
      const b = result.baseline;
      const c = result.current;
      console.log(table(
        ['', `Run ${numberOf(b.run_id)} (baseline)`, `Run ${numberOf(c.run_id)} (latest)`, 'Change'],
        [
          ['Findings', String(b.finding_count), String(c.finding_count), delta(result.comparison.finding_delta)],
          ['Opportunities', String(b.opportunity_count), String(c.opportunity_count), delta(result.comparison.opportunity_delta)],
          ['Analyzed at', dim(b.analyzed_at), dim(c.analyzed_at), ''],
        ],
      ));
      console.log('');
      info(dim('Counts per run; findings are not matched across runs. What re-analysis confirmed fixed is on each opportunity (`recurrsive opportunities`).'));
    });
}
