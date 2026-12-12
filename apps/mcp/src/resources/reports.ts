/**
 * @module @recurrsive/mcp/resources/reports
 *
 * MCP resource definitions for Recurrsive read-only data.
 *
 * Resources are identified by URIs and provide structured data that
 * AI assistants can read without side effects:
 *
 * - `recurrsive://health/latest`: the health part of the latest report
 * - `recurrsive://opportunities/top`: its open opportunities, the first 10 in detail
 * - `recurrsive://gate/verdict`: whether the project passes its gate as it stands
 * - `recurrsive://report/latest`: the whole report
 * - `recurrsive://graph/summary`: knowledge graph statistics
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { generateReport, type ReportOptions } from '@recurrsive/presentation';
import { state } from '../state.js';
import { NO_ANALYSIS_YET } from '../tools/result.js';

// ---------------------------------------------------------------------------
// Resource Registration
// ---------------------------------------------------------------------------

/**
 * Register all MCP resources with the server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerReportResources(server: McpServer): void {
  /** A resource that is a part of the one report of the latest analysis. */
  const reportResource = (name: string, uri: string, description: string, options: ReportOptions) => {
    server.resource(name, uri, { description, mimeType: 'text/markdown' }, async (u) => {
      const input = state.reportInput();
      return {
        contents: [input
          ? { uri: u.href, mimeType: 'text/markdown', text: generateReport(input, 'markdown', options) }
          : { uri: u.href, mimeType: 'text/plain', text: NO_ANALYSIS_YET }],
      };
    });
  };

  // ── recurrsive://health/latest, opportunities/top, gate/verdict, report/latest ──
  // Parts of the one report (`@recurrsive/presentation`), as every surface renders it

  reportResource('health-latest', 'recurrsive://health/latest',
    'The health index of the latest analysis (its formula, level and each dimension, "not measured" where none of its rules ran), what the analysis checked, and its findings by severity and category.',
    { sections: ['health', 'findings'] });

  reportResource('opportunities-top', 'recurrsive://opportunities/top',
    'The open opportunities of the latest analysis in rank order (closed ones counted apart), the first 10 in detail: priority and what it is made of, locations, impact, effort, evidence, and the model\'s explanation when there is one.',
    { sections: ['opportunities'], limit: 10 });

  reportResource('gate-verdict', 'recurrsive://gate/verdict',
    'Whether the analyzed project passes its gate as it stands: the verdict, the rules in force and where they come from, and the open opportunities that fail it or warn. The same verdict as the check_gate tool and `recurrsive analyze --gate`.',
    { sections: ['gate'] });

  reportResource('report-latest', 'recurrsive://report/latest',
    'The report of the latest analysis: health, the gate, findings and every open opportunity in detail. The same report as `recurrsive report` and the server\'s reports.',
    {});

  // ── recurrsive://graph/summary ─────────────────────────────────────────

  server.resource(
    'graph-summary',
    'recurrsive://graph/summary',
    {
      description: 'Knowledge graph statistics: entity and relationship counts by type.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      if (!state.isInitialized()) {
        return {
          contents: [{
            uri: uri.href,
            mimeType: 'text/plain',
            text: NO_ANALYSIS_YET,
          }],
        };
      }

      const stats = await state.getGraph().getStats();

      const lines = [
        `# Knowledge Graph Summary`,
        '',
        `**Total Entities:** ${stats.totalEntities}`,
        `**Total Relationships:** ${stats.totalRelationships}`,
        '',
        '## Entities by Type',
        '',
        '| Type | Count |',
        '| --- | --- |',
      ];

      const sortedEntityTypes = Object.entries(stats.entityCountsByType)
        .sort(([, a], [, b]) => b - a);
      for (const [entityType, count] of sortedEntityTypes) {
        lines.push(`| ${entityType} | ${count} |`);
      }

      lines.push(
        '',
        '## Relationships by Type',
        '',
        '| Type | Count |',
        '| --- | --- |',
      );

      const sortedRelTypes = Object.entries(stats.relationshipCountsByType)
        .sort(([, a], [, b]) => b - a);
      for (const [relType, count] of sortedRelTypes) {
        lines.push(`| ${relType} | ${count} |`);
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
}
