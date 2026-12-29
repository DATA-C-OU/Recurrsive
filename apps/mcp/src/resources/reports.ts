/**
 * @module mcp/resources/reports
 *
 * MCP resource definitions for the product read-only data.
 *
 * Resources are identified by URIs and provide structured data that
 * AI assistants can read without side effects:
 *
 * - `health/latest`: the health part of the latest report
 * - `opportunities/top`: its open opportunities, the first 10 in detail
 * - `gate/verdict`: whether the project passes its gate as it stands
 * - `report/latest`: the whole report
 * - `graph/summary`: knowledge graph statistics
 *
 * @packageDocumentation
 */

import type { McpServer, ReadResourceResult } from '@modelcontextprotocol/server';
import { generateReport, type ReportOptions } from '#presentation';
import { state } from '../state.js';
import { notAnalyzed } from '../tools/result.js';
import { PRODUCT } from '#core';

/** A page of this session's analysis, made now where there is none, as the tools have it; or why there is none to read. */
async function page(uri: URL, text: () => Promise<string>): Promise<ReadResourceResult> {
  try {
    await state.analyzed();
  } catch (error) {
    return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: notAnalyzed(error) }] };
  }
  return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await text() }] };
}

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
    server.registerResource(name, uri, { description, mimeType: 'text/markdown' }, (u) =>
      page(u, async () => generateReport(state.reportInput()!, 'markdown', options)));
  };

  // ── health/latest, opportunities/top, gate/verdict, report/latest ──
  // Parts of the one report (`presentation`), as every surface renders it

  reportResource('health-latest', `${PRODUCT.scheme}health/latest`,
    'The health index of the latest analysis (its formula and each dimension, "not measured" where none of its rules ran), what the analysis checked, and its findings by severity and category.',
    { sections: ['health', 'findings'] });

  reportResource('opportunities-top', `${PRODUCT.scheme}opportunities/top`,
    'The open opportunities of the latest analysis in rank order (closed ones counted apart), the first 10 in detail: priority and what it is made of, locations, impact, effort, evidence, and the model\'s explanation when there is one.',
    { sections: ['opportunities'], limit: 10 });

  reportResource('gate-verdict', `${PRODUCT.scheme}gate/verdict`,
    `Whether the analyzed project passes its gate as it stands: the verdict, the rules in force and where they come from, and the open opportunities that fail it or warn. The same verdict as the check_gate_here tool and \`${PRODUCT.command} analyze --gate\`.`,
    { sections: ['gate'] });

  reportResource('report-latest', `${PRODUCT.scheme}report/latest`,
    `The report of the latest analysis: health, the gate, findings and every open opportunity in detail. The same report as \`${PRODUCT.command} report\` and the server's reports.`,
    {});

  // ── graph/summary ─────────────────────────────────────────

  server.registerResource(
    'graph-summary',
    `${PRODUCT.scheme}graph/summary`,
    {
      description: 'Knowledge graph statistics: entity and relationship counts by type.',
      mimeType: 'text/markdown',
    },
    (uri) => page(uri, async () => {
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

      return lines.join('\n');
    }),
  );
}
