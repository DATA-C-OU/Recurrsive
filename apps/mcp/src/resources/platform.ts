/**
 * @module @recurrsive/mcp/resources/platform
 *
 * MCP resource definitions for platform-level operational data.
 *
 * Resources are identified by URIs and provide structured data that
 * AI assistants can read without side effects:
 *
 * - `recurrsive://platform/status` — Platform status overview
 * - `recurrsive://tenants/overview` — Multi-tenant overview
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGet, apiRequest } from '../api.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface HealthResponse {
  status: string;
  version: string;
  uptime: string;
}

interface Tenant {
  name: string;
  tier: string;
  projects: number;
  usagePct: number;
  activeUsers: number;
}

// ---------------------------------------------------------------------------
// Resource Registration
// ---------------------------------------------------------------------------

/**
 * Register platform MCP resources with the server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerPlatformResources(server: McpServer): void {
  // ── recurrsive://platform/status ────────────────────────────────────────

  server.resource(
    'platform-status',
    'recurrsive://platform/status',
    {
      description: 'Platform status overview including uptime, version, ' +
        'connected services, and system health indicators.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let status = 'Unknown';
      let version = 'Unknown';
      let uptime = 'Unknown';

      try {
        const health = await apiRequest<HealthResponse>('/api/v1/health');
        status = health.status ?? 'Unknown';
        version = health.version ?? 'Unknown';
        uptime = health.uptime ?? 'Unknown';
      } catch {
        // API unavailable — show unknown values
      }

      const lines = [
        '# Platform Status',
        '',
        `**Version:** ${version}`,
        `**Uptime:** ${uptime}`,
        `**Status:** ${status}`,
      ];

      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: lines.join('\n') }] };
    },
  );

  // ── recurrsive://tenants/overview ───────────────────────────────────────

  server.resource(
    'tenants-overview',
    'recurrsive://tenants/overview',
    {
      description: 'Multi-tenant overview with project counts, usage quotas, ' +
        'and billing tier information.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      let tenants: Tenant[] = [];

      try {
        tenants = await apiGet<Tenant[]>('/api/v1/tenants');
      } catch {
        // API unavailable — fall back to empty list
      }

      const lines = [
        '# Multi-Tenant Overview',
        '',
        `**Total Tenants:** ${tenants.length}`,
        `**Total Projects:** ${tenants.reduce((s, t) => s + t.projects, 0)}`,
        '',
        '| Tenant | Tier | Projects | Usage | Active Users |',
        '| --- | --- | --- | --- | --- |',
      ];

      for (const t of tenants) {
        lines.push(`| ${t.name} | ${t.tier} | ${t.projects} | ${t.usagePct}% | ${t.activeUsers} |`);
      }

      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: lines.join('\n') }] };
    },
  );

}
