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

import type { Command } from 'commander';
import { apiGet } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, error, dim, table, bold, green, red } from '../output/terminal.js';

/** `GET /api/v1/analysis/history` item. */
interface AnalysisRun {
  id: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  findingCount: number;
  opportunityCount: number;
  includeReasoning: boolean;
  status: 'success' | 'error' | string;
  error: string | null;
}

interface RunCounts {
  run?: number;
  finding_count: number;
  opportunity_count: number;
  analyzed_at: string;
}

/** `GET /api/v1/analysis/compare` data. */
interface CompareResult {
  comparison: { summary: string; [k: string]: unknown };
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
          `${r.durationMs} ms`,
        ]),
      ));
      console.log('');
      info(dim(`${runs.length} run(s) · compare with \`recurrsive comparisons diff --baseline <run>\``));
    });

  // ── comparisons diff ───────────────────────────────────────────────
  comparisons
    .command('diff')
    .description('Compare the latest run with a baseline run (default: the previous run)')
    .option('--baseline <run>', 'Baseline run number as shown by `comparisons list`')
    .option('--json', 'Output as JSON')
    .action(async (opts: { baseline?: string; json?: boolean }) => {
      let query = '';
      if (opts.baseline !== undefined) {
        const run = parseInt(opts.baseline, 10);
        if (!Number.isInteger(run) || run < 1) {
          error('--baseline must be a run number (1 = oldest).');
          process.exitCode = 1;
          return;
        }
        query = `?baseline=${run - 1}`;
      }
      let result: CompareResult;
      try {
        result = await apiGet<CompareResult>(`/api/v1/analysis/compare${query}`);
      } catch (err) {
        reportApiError('Could not compare runs', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      header('Run Comparison');
      if (result.is_first_run || !result.baseline) {
        info(`Only one run so far: ${result.current.finding_count} findings, ${result.current.opportunity_count} opportunities (${dim(result.current.analyzed_at)}).`);
        return;
      }
      const b = result.baseline;
      const c = result.current;
      console.log(table(
        ['', `Run ${b.run ?? '?'} (baseline)`, `Run ${c.run ?? '?'} (latest)`, 'Change'],
        [
          ['Findings', String(b.finding_count), String(c.finding_count), delta(c.finding_count - b.finding_count)],
          ['Opportunities', String(b.opportunity_count), String(c.opportunity_count), delta(c.opportunity_count - b.opportunity_count)],
          ['Analyzed at', dim(b.analyzed_at), dim(c.analyzed_at), ''],
        ],
      ));
      console.log('');
      info(`${bold('Server summary:')} ${result.comparison.summary}`);
      info(dim('Counts are compared per run; individual findings are not matched across runs.'));
    });
}
