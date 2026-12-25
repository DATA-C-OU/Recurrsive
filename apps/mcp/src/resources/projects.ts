/**
 * @module @recurrsive/mcp/resources/projects
 *
 * Project data from the Recurrsive server, as Markdown. Server-backed: needs
 * RECURRSIVE_API_URL and credentials; a read that fails says why.
 *
 * - `recurrsive://projects/list` — every project with where it stands, first the one that needs someone most
 * - `recurrsive://projects/comparison` — projects ranked by health
 * - `recurrsive://projects/timeline` — the recorded runs of the project RECURRSIVE_PROJECT names (or the only one)
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { counted } from '@recurrsive/core';
import { apiGet, apiGetEnvelope, apiGetList, apiResourceError } from '@recurrsive/tools';
import type { ProjectHealthRow, ProjectRecord, Timeline } from '@recurrsive/tools';
import { cell, markdownContents as markdown } from './markdown.js';

function health(score: number | null): string {
  return score === null ? 'not analyzed' : `${score}/100`;
}

/**
 * Register the project resources with the MCP server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerProjectResources(server: McpServer): void {
  server.resource(
    'projects-list',
    'recurrsive://projects/list',
    {
      description: 'The projects registered on the Recurrsive server, first the one that needs someone most: whether ' +
        'each passes its gate, what it asks and what to do next, with its repository, language, latest health score and last analysis time.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let projects: ProjectRecord[];
      try {
        projects = (await apiGetList<ProjectRecord>('/api/v1/projects')).items;
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }
      const lines = ['# Projects', '', `**Projects:** ${projects.length}`, ''];
      if (projects.length === 0) {
        lines.push('No projects yet. A project is registered when it is added in the dashboard or first analyzed.');
        return markdown(uri, lines);
      }
      lines.push(
        '| Project | Stands | Next | Repository | Language | Health | Last analysis |',
        '| --- | --- | --- | --- | --- | --- | --- |',
      );
      for (const p of projects) {
        lines.push(`| ${cell(p.name)} | ${cell(p.standing?.summary)} | ${cell(p.standing?.next?.title)} | ${cell(p.repository)} | ${cell(p.language)} | ${health(p.healthScore)} | ${cell(p.lastAnalysis, 'never')}${p.engineChanged ? ' (by a different version of Recurrsive: analyze again)' : ''}${p.lastFailure ? ` (the one after it failed: ${cell(p.lastFailure.error)})` : ''} |`);
      }
      return markdown(uri, lines);
    },
  );

  server.resource(
    'projects-comparison',
    'recurrsive://projects/comparison',
    {
      description: 'The projects on the Recurrsive server ranked by the health score of their latest analysis, ' +
        'with the average over the analyzed ones.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let rows: ProjectHealthRow[];
      let avgHealth: unknown;
      try {
        const { data, meta } = await apiGetEnvelope<ProjectHealthRow[]>('/api/v1/projects/compare/health');
        rows = data;
        avgHealth = meta['avgHealth'];
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }
      const analyzed = rows.filter((r) => r.healthScore !== null).length;
      const lines = ['# Project health comparison', ''];
      lines.push(typeof avgHealth === 'number'
        ? `**Average health of the ${analyzed} analyzed project${analyzed === 1 ? '' : 's'}:** ${avgHealth}/100`
        : '**No project has been analyzed yet.**');
      if (rows.length > 0) {
        lines.push('', '| Rank | Project | Health | Language | Last analysis |', '| --- | --- | --- | --- | --- |');
        rows.forEach((r, i) => {
          lines.push(`| ${r.healthScore === null ? '—' : i + 1} | ${cell(r.name)} | ${health(r.healthScore)} | ${cell(r.language)} | ${cell(r.lastAnalysis, 'never')} |`);
        });
      }
      return markdown(uri, lines);
    },
  );

  server.resource(
    'projects-timeline',
    'recurrsive://projects/timeline',
    {
      description: 'The timeline of the project RECURRSIVE_PROJECT names (or the server\'s only project): one row per completed ' +
        'analysis with its recorded health score, findings, open opportunities and outcomes, then the newest events.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let timeline: Timeline;
      try {
        timeline = await apiGet<Timeline>('/api/v1/timeline');
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }
      const lines = ['# Timeline', '', `**Completed analyses:** ${timeline.snapshots.length}`, ''];
      if (timeline.snapshots.length > 0) {
        lines.push(
          '| Run | Completed | Health | Findings | Open opportunities | Fixes verified | Regressions | With more occurrences | No longer detected |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
        );
        timeline.snapshots.forEach((s, i) => {
          lines.push(`| ${i + 1} | ${cell(s.timestamp)} | ${s.overall_health}/100 | ${s.finding_count} | ${s.opportunity_count} | ${s.changes.validated} | ${s.changes.regressed} | ${s.changes.grown ?? 0} | ${s.changes.no_longer_detected} |`);
        });
      }
      const events = timeline.events.slice(0, 10);
      if (events.length > 0) {
        lines.push('', `## Newest events (${counted(events.length)} of ${counted(timeline.events.length)})`, '');
        for (const e of events) lines.push(`- ${cell(e.timestamp)} **${cell(e.title)}**: ${cell(e.description)}`);
      }
      return markdown(uri, lines);
    },
  );
}
