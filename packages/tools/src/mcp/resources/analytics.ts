/**
 * @module @recurrsive/tools/mcp/resources/analytics
 *
 * How a project stands and how it got there, as Markdown. A read that fails
 * says why.
 *
 * - `recurrsive://projects/{project}/summary`: runs, health score and its dimensions, outcomes and the trend per run
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { apiGet } from '../../api.js';
import type { AnalyticsSummary, HealthScore } from '../../server-types.js';
import { cell } from './markdown.js';
import { registerProjectPage } from './per-project.js';

/** How the health score moved since the run before, in words: `+3`, `-2`, `unchanged`; or that there is no run before. */
export function scoreChange(change: number | null): string {
  if (change === null) return 'no earlier recorded score';
  return `${change === 0 ? 'unchanged' : change > 0 ? `+${change}` : String(change)} since the previous run`;
}

/**
 * Register the analytics resources with the MCP server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerAnalyticsResources(server: McpServer): void {
  registerProjectPage(server, {
    page: 'summary',
    title: 'summary',
    description: 'How a project stands: its analysis runs, the health score with its change and per-dimension scores, open ' +
      'opportunities, verified fixes, regressions, and the health and counts recorded by each run.',
    async read() {
      const [summary, health] = await Promise.all([
        apiGet<AnalyticsSummary>('/api/v1/analytics/summary'),
        apiGet<HealthScore>('/api/v1/health-score'),
      ]);
      const change = scoreChange(health.change);
      const lines = [
        '# Summary',
        '',
        `**Health score:** ${health.overall}/100 (${change})`,
        `**Analyzed at:** ${health.analyzed_at}`,
        `**Analysis runs on record:** ${summary.analysis_runs} (${summary.successful_runs} completed)`,
        `**Findings:** ${summary.total_findings}`,
        `**Open opportunities:** ${summary.open_opportunities}`,
        `**Fixes verified by re-analysis:** ${summary.opportunities_validated}`,
        `**No longer detected (not counted as fixes):** ${summary.no_longer_detected}`,
        `**Regressions:** ${summary.regressions}`,
        '',
        '## Dimensions',
        '',
        // Said whenever not every rule ran: the scores are from the rules that did
        ...(health.coverage.complete ? [] : [health.coverage.summary, '']),
        '| Dimension | Score | Trend | Basis |',
        '| --- | --- | --- | --- |',
      ];
      for (const d of health.dimension_details) {
        lines.push(d.score === null
          ? `| ${cell(d.dimension)} | not measured | — | ${cell(d.evidence.join('; '))} |`
          : `| ${cell(d.dimension)} | ${d.score}/100 | ${cell(d.trend)} | ${cell(d.evidence.join('; '))} |`);
      }
      if (summary.trends.length > 0) {
        lines.push(
          '',
          '## Per completed run',
          '',
          '| Date | Health | Findings | Opportunities |',
          '| --- | --- | --- | --- |',
        );
        for (const t of summary.trends) {
          lines.push(`| ${cell(t.date)} | ${t.health}/100 | ${t.findings} | ${t.opportunities} |`);
        }
      }
      return lines;
    },
  });
}
