/**
 * @module @recurrsive/cli/commands/analytics
 *
 * `recurrsive analytics` — server-side analysis statistics.
 *
 * Server endpoints:
 * - `GET /api/v1/analytics/summary`        — run count, findings, per-run trend
 * - `GET /api/v1/analytics/top-categories` — finding counts by category
 *
 * Every value is measured: validated outcomes come from re-analysis, and each
 * run's health score is the one recorded when it completed.
 *
 * @packageDocumentation
 */

import { largest, plural, counted } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet, ApiError } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, dim, table, bold, cyan } from '../output/terminal.js';

/** One point of the server's per-run trend. */
interface TrendPoint {
  date: string;
  findings: number;
  opportunities: number;
  health: number | null;
}

/** `GET /api/v1/analytics/summary` data. */
interface AnalyticsSummary {
  analysis_runs: number;
  successful_runs: number;
  total_findings: number;
  open_opportunities: number;
  opportunities_validated: number;
  no_longer_detected: number;
  regressions: number;
  health_score: number | null;
  trends: TrendPoint[];
}

/** `GET /api/v1/analytics/top-categories` item. */
interface CategoryStat {
  name: string;
  count: number;
  percentage: number;
}

/** Runs the summary lists; the rest are in `--json`. */
const RUNS_LISTED = 20;

/** Register the `analytics` command on the Commander program. */
export function registerAnalyticsCommand(program: Command): void {
  const analytics = program
    .command('analytics')
    .description('Server-side analysis statistics');

  // ── analytics summary ─────────────────────────────────────────────────
  analytics
    .command('summary')
    .description('Analysis runs and finding counts recorded by the server')
    .option('--json', 'Output the server payload as JSON')
    .action(async (opts: { json?: boolean }) => {
      let summary: AnalyticsSummary;
      try {
        summary = await apiGet<AnalyticsSummary>('/api/v1/analytics/summary');
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          info('The server has not run an analysis yet (POST /api/v1/analyze).');
          return;
        }
        reportApiError('Could not load the analytics summary', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }

      header('Analytics Summary');
      info(`${bold('Analysis runs on record:')}  ${cyan(String(summary.analysis_runs))} (${summary.successful_runs} successful)`);
      info(`${bold('Findings (latest run):')}    ${cyan(String(summary.total_findings))}`);
      info(`${bold('Open opportunities:')}       ${cyan(String(summary.open_opportunities))}`);
      info(`${bold('Validated by re-analysis:')} ${cyan(String(summary.opportunities_validated))}`);
      info(`${bold('No longer detected:')}       ${cyan(String(summary.no_longer_detected ?? 0))} ${dim('(not counted as fixes)')}`);
      info(`${bold('Regressions:')}              ${cyan(String(summary.regressions))}`);
      info(`${bold('Health score:')}             ${cyan(summary.health_score === null ? 'n/a' : `${summary.health_score}/100`)}`);
      if (summary.trends.length > 0) {
        console.log('');
        console.log(table(['Run date', 'Findings', 'Opportunities', 'Health'], summary.trends.slice(-RUNS_LISTED).map((t) => [
          t.date, String(t.findings), String(t.opportunities), t.health === null ? '–' : String(t.health),
        ])));
        console.log('');
        const total = summary.trends.length;
        info(dim(total > RUNS_LISTED ? `The newest ${counted(RUNS_LISTED)} of ${counted(total)} successful runs on record; --json gives them all` : plural(total, 'successful run')));
      }
    });

  // ── analytics categories ──────────────────────────────────────────────
  analytics
    .command('categories')
    .description('Finding counts by category (latest server analysis)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let categories: CategoryStat[];
      try {
        categories = await apiGet<CategoryStat[]>('/api/v1/analytics/top-categories');
      } catch (err) {
        reportApiError('Could not load finding categories', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(categories, null, 2));
        return;
      }

      header('Finding Categories');
      if (categories.length === 0) {
        info('No findings on the server yet.');
        return;
      }
      const maxName = largest(categories.map((c) => c.name.length));
      for (const cat of categories) {
        const bar = '█'.repeat(Math.max(1, Math.round(cat.percentage / 2)));
        console.log(`  ${bold(cat.name.padEnd(maxName))}  ${cyan(bar)} ${dim(`${cat.count} (${cat.percentage}%)`)}`);
      }
      console.log('');
      info(dim(`${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}`));
    });
}
