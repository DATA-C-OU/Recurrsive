/**
 * @module @recurrsive/mcp/resources/analytics
 *
 * The Recurrsive server's analytics for the project RECURRSIVE_PROJECT names
 * (or its only project), as Markdown. Server-backed: needs
 * RECURRSIVE_API_URL and credentials; a read that fails says why.
 *
 * - `recurrsive://analytics/summary` — runs, health score and its dimensions, outcomes and the trend per run
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGet, apiResourceError } from '../api.js';
import type { AnalyticsSummary, HealthScore } from '../server-types.js';
import { cell, markdownContents } from './markdown.js';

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
  server.resource(
    'analytics-summary',
    'recurrsive://analytics/summary',
    {
      description: 'Analytics of the project RECURRSIVE_PROJECT names (or the Recurrsive server\'s only project): analysis runs, the health ' +
        'score with its change and per-dimension scores, open opportunities, rule-level validations, regressions, and the ' +
        'health and counts recorded by each run.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let summary: AnalyticsSummary;
      let health: HealthScore;
      try {
        [summary, health] = await Promise.all([
          apiGet<AnalyticsSummary>('/api/v1/analytics/summary'),
          apiGet<HealthScore>('/api/v1/health-score'),
        ]);
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }

      const change = scoreChange(health.change);
      const lines = [
        '# Analytics summary',
        '',
        `**Health score:** ${health.overall}/100 (${change})`,
        `**Analyzed at:** ${health.analyzed_at}`,
        `**Analysis runs:** ${summary.analysis_runs} (${summary.successful_runs} completed)`,
        `**Findings:** ${summary.total_findings}`,
        `**Open opportunities:** ${summary.open_opportunities}`,
        `**Rule-level validations by re-analysis:** ${summary.opportunities_validated}`,
        `**No longer detected (not counted as fixes):** ${summary.no_longer_detected}`,
        `**Regressions:** ${summary.regressions}`,
        '',
        '## Dimensions',
        '',
        // Said whenever not every rule ran: the scores are from the rules that did
        ...(health.coverage.complete ? [] : [health.coverage.summary, '']),
        '| Dimension | Score | Level | Trend | Basis |',
        '| --- | --- | --- | --- | --- |',
      ];
      for (const d of health.dimension_details) {
        lines.push(d.score === null || d.level === null
          ? `| ${cell(d.dimension)} | not measured | — | — | ${cell(d.evidence.join('; '))} |`
          : `| ${cell(d.dimension)} | ${d.score}/100 | ${cell(d.level)} | ${cell(d.trend)} | ${cell(d.evidence.join('; '))} |`);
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
      return markdownContents(uri, lines);
    },
  );
}
