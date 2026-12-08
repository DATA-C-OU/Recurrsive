/**
 * @module @recurrsive/mcp/resources/governance
 *
 * MCP resource definitions for governance data.
 *
 * Resources are identified by URIs and provide structured data that
 * AI assistants can read without side effects:
 *
 * - `recurrsive://policies/active` — Active policy sets with rules and a compliance summary of the
 *   local analysis (`analyze_project`)
 * - `recurrsive://webhooks/status` — Webhooks on the Recurrsive server (server-backed: needs
 *   RECURRSIVE_API_URL and credentials)
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PolicyEngine, BUILTIN_POLICIES } from '@recurrsive/policy';
import { CLOSED_STATUSES } from '@recurrsive/opportunities';
import { state } from '../state.js';
import { apiGet, apiGetList, apiResourceError } from '../api.js';
import type { Webhook } from '../server-types.js';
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
  // ── recurrsive://policies/active ──────────────────────────────────────

  server.resource(
    'policies-active',
    'recurrsive://policies/active',
    {
      description: 'Active policy sets with their rules and a compliance summary ' +
        'computed against current opportunities.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const engine = new PolicyEngine(BUILTIN_POLICIES);
      const policySets = engine.getPolicies();
      const activeSets = policySets.filter((ps) => ps.enabled);

      const lines = [
        `# Active Policies`,
        '',
        `**Total Policy Sets:** ${policySets.length}`,
        `**Active:** ${activeSets.length}`,
        '',
      ];

      // List each active policy set with its rules
      for (const ps of activeSets) {
        lines.push(
          `## ${ps.name}`,
          '',
          `> ${ps.description}`,
          '',
          `| Rule | Scope | Action | Condition |`,
          `| --- | --- | --- | --- |`,
        );

        for (const rule of ps.rules) {
          lines.push(
            `| ${rule.name} | ${rule.scope} | \`${rule.action}\` | \`${rule.condition}\` |`,
          );
        }

        lines.push('');
      }

      // Compliance summary if analysis has been run
      if (state.isInitialized()) {
        const manager = state.getOpportunities();
        // Open opportunities: a fixed or rejected one is nobody's to approve or block
        const opportunities = manager.list().filter((o) => !CLOSED_STATUSES.has(o.status));

        if (opportunities.length > 0) {
          let passed = 0;
          let blocked = 0;
          let needsApproval = 0;
          let warned = 0;

          for (const opp of opportunities) {
            const result = engine.passes(opp);
            if (result.passed) passed++;
            if (result.effectiveAction === 'block') blocked++;
            else if (result.effectiveAction === 'require_approval') needsApproval++;
            else if (result.effectiveAction === 'warn') warned++;
          }

          const total = opportunities.length;
          const complianceRate = total > 0 ? Math.round((passed / total) * 100) : 100;

          lines.push(
            '## Compliance Summary',
            '',
            `| Metric | Value |`,
            `| --- | --- |`,
            `| Open opportunities | ${total} |`,
            `| Passing every policy | ${passed} |`,
            `| Blocked | ${blocked} |`,
            `| Needs approval | ${needsApproval} |`,
            `| Passing with a warning | ${warned} |`,
            `| Opportunities passing every policy | ${complianceRate}% |`,
          );
        }
      } else {
        lines.push(
          '> No analysis has been run yet. Use the "analyze_project" tool to see compliance data.',
        );
      }

      return {
        contents: [{
          uri: uri.href,
          mimeType: 'text/markdown',
          text: lines.join('\n'),
        }],
      };
    },
  );

  // ── recurrsive://webhooks/status (server-backed) ─────────────────────

  server.resource(
    'webhooks-status',
    'recurrsive://webhooks/status',
    {
      description: 'Webhooks registered on the Recurrsive server with their events, state, deliveries and ' +
        'failures, and the events the server can send.',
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
          '| ID | URL | Events | State | Deliveries | Failures | Last delivered |',
          '| --- | --- | --- | --- | --- | --- | --- |',
        );
        for (const wh of webhooks) {
          lines.push(`| ${cell(wh.id)} | ${cell(wh.url)} | ${cell(wh.events.join(', '))} | ${wh.active ? 'active' : 'disabled'} | ${wh.delivery_count} | ${wh.failure_count} | ${cell(wh.last_delivery_at, 'never')} |`);
        }
        lines.push('');
      }
      lines.push('## Events the server sends', '');
      for (const e of events) lines.push(`- \`${e.event}\`: ${e.description}`);
      return markdownContents(uri, lines);
    },
  );
}
