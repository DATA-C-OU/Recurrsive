/**
 * @module @recurrsive/mcp/resources/platform
 *
 * The Recurrsive server's own status, as Markdown. Server-backed: needs
 * RECURRSIVE_API_URL and credentials; a read that fails says why.
 *
 * - `recurrsive://platform/status` — version, uptime, store, the analysis pipeline, graph size and health score
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGet, connection, apiResourceError } from '@recurrsive/tools';
import type { ServerHealth } from '@recurrsive/tools';
import { cell, markdownContents } from './markdown.js';

function duration(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return [d ? `${d} d` : '', h ? `${h} h` : '', `${m} min`].filter(Boolean).join(' ');
}

/**
 * Register the platform resources with the MCP server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerPlatformResources(server: McpServer): void {
  server.resource(
    'platform-status',
    'recurrsive://platform/status',
    {
      description: 'Status of the Recurrsive server this MCP server is configured for: version, uptime, store, the ' +
        'analysis pipeline\'s phase, knowledge-graph size, current health score, memory and load.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let status: ServerHealth;
      try {
        status = await apiGet<ServerHealth>('/api/v1/health/dashboard');
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }
      const lines = [
        '# Server status',
        '',
        `**Server:** ${connection().address}`,
        `**Version:** ${cell(status.version)}`,
        `**Uptime:** ${duration(status.uptime_seconds)}`,
        `**Store:** ${cell(status.store)}`,
        `**Analysis:** ${cell(status.analysis.phase)}${status.analysis.completed_at ? ` (last completed ${status.analysis.completed_at})` : ''}`,
        ...(status.analysis.error ? [`**Last analysis error:** ${cell(status.analysis.error)}`] : []),
        `**Knowledge graph:** ${status.graph ? `${plural(status.graph.entities, 'entity', 'entities')}, ${plural(status.graph.relationships, 'relationship')}` : 'no project loaded'}`,
        `**Health score:** ${status.overall_score === null ? 'no analysis yet' : `${status.overall_score}/100`}`,
        `**Server process memory:** ${Math.round(status.memory_rss_bytes / (1024 * 1024))} MB`,
        `**Load average (1, 5, 15 min):** ${status.load_average.map((n) => n.toFixed(2)).join(', ')}`,
      ];
      return markdownContents(uri, lines);
    },
  );
}
