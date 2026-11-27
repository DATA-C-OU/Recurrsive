/**
 * @module @recurrsive/cli/commands/analytics
 *
 * `recurrsive analytics` — server-side analysis statistics.
 *
 * Server endpoints:
 * - `GET /api/v1/analytics/summary`        — run count, findings, per-run trend
 * - `GET /api/v1/analytics/top-categories` — finding counts by category
 *
 * The human-readable summary shows only fields that are measured: the server's
 * `findings_resolved` / `resolution_rate` / per-point `resolved` currently hold
 * opportunity counts rather than resolved findings, so they are not presented
 * as resolutions (`--json` passes the server payload through unchanged).
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { apiGet } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, dim, table, bold, cyan } from '../output/terminal.js';

/** One point of the server's per-run trend. */
interface TrendPoint {
  date: string;
  findings: number;
  resolved: number;
  health: number;
}

/** `GET /api/v1/analytics/summary` data. */
interface AnalyticsSummary {
  analysis_runs: number;
  total_findings: number;
  findings_resolved: number;
  resolution_rate: number;
  avg_health_score: number;
  trends: TrendPoint[];
}

/** `GET /api/v1/analytics/top-categories` item. */
interface CategoryStat {
  name: string;
  count: number;
  percentage: number;
}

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
        reportApiError('Could not load the analytics summary', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }

      header('Analytics Summary');
      if (summary.analysis_runs === 0) {
        info('The server has not run an analysis yet (POST /api/v1/analyze).');
        return;
      }
      info(`${bold('Analysis runs:')}            ${cyan(String(summary.analysis_runs))}`);
      info(`${bold('Findings (latest run):')}    ${cyan(String(summary.total_findings))}`);
      if (summary.trends.length > 0) {
        console.log('');
        console.log(table(['Run date', 'Findings'], summary.trends.map((t) => [t.date, String(t.findings)])));
        console.log('');
        info(dim(`${summary.trends.length} successful run(s)`));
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
      const maxName = Math.max(...categories.map((c) => c.name.length));
      for (const cat of categories) {
        const bar = '█'.repeat(Math.max(1, Math.round(cat.percentage / 2)));
        console.log(`  ${bold(cat.name.padEnd(maxName))}  ${cyan(bar)} ${dim(`${cat.count} (${cat.percentage}%)`)}`);
      }
      console.log('');
      info(dim(`${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}`));
    });
}
