/**
 * @module @recurrsive/tools/mcp/resources/platform
 *
 * The Recurrsive server's own status, as Markdown; how each project stands is
 * on `recurrsive://projects/list`. A read that fails says why.
 *
 * - `recurrsive://platform/status`: version, build, uptime, store, memory and load
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { apiGet, apiResourceError } from '../../api.js';
import { connection } from '../../connection.js';
import type { ServerHealth } from '../../server-types.js';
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
  server.registerResource(
    'platform-status',
    'recurrsive://platform/status',
    {
      description: 'How the Recurrsive server itself runs: its version and the commit it was built from, uptime, store, memory and load.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let status: ServerHealth;
      try {
        status = await apiGet<ServerHealth>('/api/v1/health/detailed');
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }
      const lines = [
        '# Server status',
        '',
        `**Server:** ${connection().address}`,
        `**Version:** ${cell(status.version)}${status.commit ? ` (commit ${status.commit.slice(0, 7)})` : ''}`,
        `**Uptime:** ${duration(status.uptime)}`,
        `**Store:** ${cell(status.store)}`,
        `**Server process memory:** ${Math.round(status.process.rss / (1024 * 1024))} MB`,
        `**Load average (1, 5, 15 min):** ${status.system.load_average.map((n) => n.toFixed(2)).join(', ')}`,
      ];
      return markdownContents(uri, lines);
    },
  );
}
