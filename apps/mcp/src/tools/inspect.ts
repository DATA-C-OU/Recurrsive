/**
 * @module @recurrsive/mcp/tools/inspect
 *
 * MCP tool definitions for entity inspection and impact analysis. Local: they
 * read the analysis run in this process by `analyze_project`.
 *
 * Provides six tools:
 * - `list_findings` — List analysis findings with optional severity filter
 * - `get_entity` — An entity's details and what it is connected to, a kind at a time
 * - `trace_dependency` — What an entity depends on, and the chain that leads to another
 * - `explain_entity` — LLM-powered entity explanation (requires reasoning config)
 * - `analyze_impact` — What depends on an entity (imports, dependencies, model use)
 * - `search_graph` — Search the knowledge graph
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Finding } from '@recurrsive/core';
import { EntityTypeSchema, OpportunityCategorySchema, RelationTypeSchema, SeveritySchema, inListingOrder } from '@recurrsive/core';
import { CATEGORY_DIMENSION, HEALTH_DIMENSIONS } from '@recurrsive/engine';
import { state } from '../state.js';
import { noAnalysisResult } from './result.js';
import { defineTool } from './define.js';
import { answeredFor, dependenceOf, dependencyReport, impactReport } from './impact.js';
import { connectionSections } from './connections.js';
import { EXPLAINED_CONNECTIONS, formatEntityDetail, modelExplanation, structuredExplanation } from './entity-explanation.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format a finding into a compact summary string.
 *
 * @param finding - The finding to format.
 * @returns A multi-line text summary.
 */
function formatFindingSummary(finding: Finding): string {
  const lines = [
    `## ${finding.title}`,
    `- **ID:** ${finding.id}`,
    `- **Analyzer:** ${finding.analyzer_id}`,
    `- **Severity:** ${finding.severity}`,
    `- **Category:** ${finding.category}`,
    `- **Confidence:** ${(finding.confidence * 100).toFixed(0)}%`,
    `- **Created:** ${finding.created_at}`,
    '',
    finding.description,
  ];

  if (finding.suggested_fix) {
    lines.push('', `**Suggested Fix:** ${finding.suggested_fix}`);
  }

  if (finding.locations.length > 0) {
    lines.push('', '**Locations:**');
    for (const loc of finding.locations) {
      const lineRange = loc.start_line
        ? `:${loc.start_line}${loc.end_line ? `-${loc.end_line}` : ''}`
        : '';
      lines.push(`- \`${loc.file}${lineRange}\``);
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all inspect tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerInspectTools(server: McpServer): void {
  // ── list_findings ──────────────────────────────────────────────────────

  defineTool(

    server,
    'list_findings',
    'List analysis findings from the most recent analysis run. ' +
    'Findings are the rules\' observations, one per rule and place; each rule\'s findings are grouped, ' +
    'deterministically, into one opportunity. Supports severity, category and health-dimension filters.',
    {
      severity: SeveritySchema.optional().describe('Only findings of this severity'),
      category: OpportunityCategorySchema.optional().describe('Only findings of this category'),
      dimension: z.enum(HEALTH_DIMENSIONS).optional().describe('Only the findings a health dimension\'s score is computed from (those in the categories it covers)'),
      limit: z.number().int().min(1).optional().describe('Maximum number of findings to return (default: 20)'),
    },
    async ({ severity, category, dimension, limit }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const cache = state.getAnalysisCache();
        if (!cache) {
          return noAnalysisResult();
        }

        // The order every surface lists findings in, on a copy: the cache keeps the engine's order
        let findings = inListingOrder(cache.findings);

        // A value outside a filter's vocabulary never reaches here: the tool's schema refuses it
        if (severity !== undefined) findings = findings.filter((f) => f.severity === severity);
        if (category !== undefined) findings = findings.filter((f) => f.category === category);
        if (dimension !== undefined) findings = findings.filter((f) => CATEGORY_DIMENSION[f.category] === dimension);

        const maxResults = limit ?? 20;
        const limited = findings.slice(0, maxResults);

        if (limited.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No findings match the specified filters.',
            }],
          };
        }

        const output = [
          `# Analysis Findings (${limited.length} of ${findings.length} total)`,
          '',
        ];

        for (const finding of limited) {
          output.push(formatFindingSummary(finding));
          output.push('', '---', '');
        }

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to list findings: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── get_entity ─────────────────────────────────────────────────────────

  defineTool(

    server,
    'get_entity',
    'Get one entity of the knowledge graph: its properties, where it is, and its own relationships a kind at a time ' +
    '("Imported by", "Contains"), each with how many there are and a page of the entities at the other end, by path ' +
    'or qualified name.',
    {
      entity_id: z.string().describe('UUID of the entity to retrieve'),
      direction: z.enum(['out', 'in']).optional().describe('Only relationships from the entity ("out": what it imports, contains) or to it ("in": what imports it)'),
      relationship: RelationTypeSchema.optional().describe('Only relationships of this type'),
      limit: z.number().int().min(1).max(200).optional().describe('Connections of each kind to list (default 20)'),
      offset: z.number().int().min(0).optional().describe('Connections of each kind to skip first (default 0)'),
    },
    async ({ entity_id, direction, relationship, limit, offset }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const entity = await graph.getEntity(entity_id);

        if (!entity) {
          return {
            content: [{
              type: 'text' as const,
              text: `Entity not found: ${entity_id}`,
            }],
            isError: true,
          };
        }

        const connections = await graph.connections(entity_id, {
          ...(direction ? { direction } : {}), ...(relationship ? { type: relationship } : {}), limit: limit ?? 20, offset: offset ?? 0,
        });
        const output = [
          `# Entity: ${entity.name}`,
          '',
          formatEntityDetail(entity),
          '',
          '## Connections',
          '',
          ...connectionSections(connections, offset ?? 0),
        ];

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to get entity: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── trace_dependency ───────────────────────────────────────────────────

  defineTool(

    server,
    'trace_dependency',
    'What an entity depends on, directly and through others: the files it imports, the packages and models it uses, ' +
    'followed transitively, the nearest first. With a target, says whether it depends on that one and by which ' +
    'shortest chain. Calls between functions are not extracted, so a function, class or endpoint is answered for the ' +
    'file that contains it, and the answer says so.',
    {
      source_id: z.string().describe('UUID of the entity to trace from'),
      target_id: z
        .string()
        .optional()
        .describe(
          'Optional UUID of another entity: whether the first depends on it, and the shortest chain between them.',
        ),
    },
    async ({ source_id, target_id }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();

        // Verify the source entity exists
        const sourceEntity = await graph.getEntity(source_id);
        if (!sourceEntity) {
          return {
            content: [{
              type: 'text' as const,
              text: `Source entity not found: ${source_id}`,
            }],
            isError: true,
          };
        }

        const source = await answeredFor(graph, sourceEntity);
        if (typeof source === 'string') return { content: [{ type: 'text' as const, text: source }] };
        const asked = target_id ? await graph.getEntity(target_id) : null;
        if (target_id && !asked) {
          return { content: [{ type: 'text' as const, text: `Target entity not found: ${target_id}` }], isError: true };
        }
        const target = asked ? await answeredFor(graph, asked) : null;
        if (typeof target === 'string') return { content: [{ type: 'text' as const, text: target }] };
        const text = dependencyReport(
          source.entity, [...source.notes, ...(target?.notes ?? [])], await dependenceOf(graph, source.entity, 'out'), target?.entity,
        );
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Dependency trace failed: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── explain_entity ─────────────────────────────────────────────────────

  defineTool(

    server,
    'explain_entity',
    'Use the LLM to explain what an entity does based on its knowledge ' +
    'graph context: its properties and its own relationships, the first ' +
    `${EXPLAINED_CONNECTIONS} of each kind. ` +
    'NOTE: Requires RECURRSIVE_LLM_API_KEY environment variable to be set.',
    {
      entity_id: z.string().describe('UUID of the entity to explain'),
    },
    async ({ entity_id }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const entity = await graph.getEntity(entity_id);
        if (!entity) {
          return { content: [{ type: 'text' as const, text: `Entity not found: ${entity_id}` }], isError: true };
        }

        const connections = await graph.connections(entity_id, { limit: EXPLAINED_CONNECTIONS });
        const apiKey = process.env['RECURRSIVE_LLM_API_KEY'];
        const text = apiKey ? await modelExplanation(entity, connections, apiKey) : structuredExplanation(entity, connections);
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to explain entity: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── analyze_impact ─────────────────────────────────────────────────────

  defineTool(

    server,
    'analyze_impact',
    'List what depends on an entity in the knowledge graph: the files that import a file or module, and the files and ' +
    'manifests that use a dependency or a model, followed transitively. Calls between functions are not extracted, so ' +
    'for a function, class or endpoint the tool analyses the file that contains it, and says so.',
    {
      entity_id: z.string().describe('UUID of the entity (file, module, dependency or model; a function, class or endpoint is answered for its file)'),
    },
    async ({ entity_id }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const asked = await graph.getEntity(entity_id);
        if (!asked) {
          return { content: [{ type: 'text' as const, text: `Entity not found: ${entity_id}` }], isError: true };
        }
        const answer = await answeredFor(graph, asked);
        if (typeof answer === 'string') return { content: [{ type: 'text' as const, text: answer }] };
        const text = impactReport(answer.entity, answer.notes, await dependenceOf(graph, answer.entity, 'in'));
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Impact analysis failed: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── search_graph ─────────────────────────────────────────────────────

  defineTool(

    server,
    'search_graph',
    'Search the knowledge graph: the entities whose name, qualified name or description contains a term of the query, wherever in it and whatever its case ("analysis" finds runAnalysis). The closest first: a name or a path that is the query ("src/auth.ts"), a path that ends with it, then names holding more of its terms, names that begin with it, shorter names; other matches in a path or a description come last.',
    {
      query: z.string().describe(
        'Terms separated by spaces; an entity containing any of them is found. Examples: "auth", "payment handler", "server.ts".',
      ),
      type: EntityTypeSchema.optional().describe('Only entities of this type'),
      limit: z.number().int().min(1).max(100).optional().describe('Maximum number of results to return (default 20)'),
    },
    async ({ query, type, limit: asked }) => {
      const limit = asked ?? 20;
      if (!state.isInitialized()) {
        return noAnalysisResult();
      }

      try {
        const graph = state.getGraph();
        // The graph's own search, as every surface uses it
        const results = await graph.searchEntities(query, { ...(type ? { type } : {}), limit });

        if (results.length === 0) {
          return {
            content: [
              {
                type: 'text' as const,
                text: `No entities found matching "${query}"${type ? ` (type: ${type})` : ''}.`,
              },
            ],
          };
        }

        const lines: string[] = [
          `# Search Results for "${query}"`,
          '',
          `Found **${results.length}** ${results.length === 1 ? 'entity' : 'entities'}${type ? ` of type \`${type}\`` : ''}:`,
          '',
        ];

        for (const entity of results) {
          lines.push(`## ${entity.name}`);
          lines.push(`- **ID:** \`${entity.id}\``);
          lines.push(`- **Type:** ${entity.type}`);
          lines.push(`- **Qualified Name:** \`${entity.qualified_name}\``);
          if (entity.description) {
            lines.push(`- **Description:** ${entity.description}`);
          }
          if (entity.source_location) {
            const loc = entity.source_location;
            lines.push(`- **Location:** ${loc.file}:${loc.start_line}-${loc.end_line}`);
          }
          lines.push('');
        }

        return {
          content: [{ type: 'text' as const, text: lines.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Search failed: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
