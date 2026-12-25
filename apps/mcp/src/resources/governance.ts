/**
 * @module @recurrsive/mcp/resources/governance
 *
 * MCP resource definitions for governance data.
 *
 * Resources are identified by URIs and provide structured data that
 * AI assistants can read without side effects:
 *
 * - `recurrsive://webhooks/status` — Webhooks on the Recurrsive server (server-backed: needs
 *   RECURRSIVE_API_URL and credentials)
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGet, apiGetList, apiResourceError } from '@recurrsive/tools';
import type { Webhook } from '@recurrsive/tools';
import { cell, markdownContents } from './markdown.js';

// ---------------------------------------------------------------------------
// Resource Registration
// ---------------------------------------------------------------------------

/**
 * Register governance MCP resources with the server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerGovernanceResources(server: McpServer): void {
  // ── recurrsive://webhooks/status (server-backed) ─────────────────────

  server.resource(
    'webhooks-status',
    'recurrsive://webhooks/status',
    {
      description: 'Webhooks registered on the Recurrsive server: where each posts, what it is sent, its state and ' +
        'how its deliveries went, and the events the server can send.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let webhooks: Webhook[];
      let events: Array<{ event: string; description: string }>;
      try {
        [webhooks, events] = await Promise.all([
          apiGetList<Webhook>('/api/v1/webhooks').then((r) => r.items),
          apiGet<Array<{ event: string; description: string }>>('/api/v1/webhooks/events'),
        ]);
      } catch (error) {
        throw apiResourceError(error, uri.href);
      }

      const totalDeliveries = webhooks.reduce((sum, w) => sum + w.delivery_count, 0);
      const totalFailures = webhooks.reduce((sum, w) => sum + w.failure_count, 0);
      const lines = [
        '# Webhooks',
        '',
        `**Registered:** ${webhooks.length} (${webhooks.filter((w) => w.active).length} active)`,
        `**Deliveries:** ${totalDeliveries}, of which failed: ${totalFailures}`,
        '',
      ];
      if (webhooks.length > 0) {
        lines.push(
          '| ID | Address | What it is sent | State | Deliveries | Failures | Latest |',
          '| --- | --- | --- | --- | --- | --- | --- |',
        );
        for (const wh of webhooks) {
          lines.push(`| ${cell(wh.id)} | ${cell(wh.address)} | ${cell(wh.sends)} | ${wh.active ? 'active' : 'paused'} | ${wh.delivery_count} | ${wh.failure_count} | ${cell(wh.last_delivery ? `${wh.last_delivery.event}: ${wh.last_delivery.error ?? wh.last_delivery.status} (${wh.last_delivery.at})` : undefined, 'nothing sent yet')} |`);
        }
        lines.push('');
      }
      lines.push('## Events the server sends', '');
      for (const e of events) lines.push(`- \`${e.event}\`: ${e.description}`);
      return markdownContents(uri, lines);
    },
  );
}
