/**
 * @module @recurrsive/mcp/tools/inspect
 *
 * MCP tool definitions for entity inspection and impact analysis. Local: they
 * read the analysis run in this process by `analyze_project`.
 *
 * Provides six tools:
 * - `list_findings` — List analysis findings with optional severity filter
 * - `get_entity` — Get full entity details by ID from the knowledge graph
 * - `trace_dependency` — Trace dependency chain between entities
 * - `explain_entity` — LLM-powered entity explanation (requires reasoning config)
 * - `analyze_impact` — What depends on an entity (imports, dependencies, model use)
 * - `search_graph` — Search the knowledge graph
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Finding, Relationship } from '@recurrsive/core';
import { EntityTypeSchema, OpportunityCategorySchema, SeveritySchema, inListingOrder } from '@recurrsive/core';
import { CATEGORY_DIMENSION, HEALTH_DIMENSIONS } from '@recurrsive/engine';
import { findDependencyTree } from '@recurrsive/graph';
import { state } from '../state.js';
import { noAnalysisResult } from './result.js';
import { defineTool } from './define.js';
import { answeredFor, dependentsOf, impactReport } from './impact.js';
import { entityContext, formatEntityDetail, modelExplanation, structuredExplanation } from './entity-explanation.js';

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


/**
 * Format a relationship into a compact string.
 *
 * @param rel - The relationship to format.
 * @returns Single-line markdown summary.
 */
function formatRelationship(rel: Relationship): string {
  return (
    `- \`${rel.source_id}\` —[**${rel.type}**]→ \`${rel.target_id}\`` +
    ` (confidence: ${(rel.confidence * 100).toFixed(0)}%)`
  );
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
    'Get the full details of a specific entity from the knowledge graph, ' +
    'including its properties, source location, and related entities ' +
    '(neighbors at depth 1).',
    {
      entity_id: z.string().describe('UUID of the entity to retrieve'),
    },
    async ({ entity_id }) => {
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

        const output = [
          `# Entity: ${entity.name}`,
          '',
          formatEntityDetail(entity),
          '',
        ];

        // Fetch neighbors
        const neighbors = await graph.getNeighbors(entity_id, 1);
        const relatedEntities = neighbors.entities.filter((e) => e.id !== entity_id);

        if (relatedEntities.length > 0) {
          output.push('## Related Entities', '');
          for (const related of relatedEntities) {
            output.push(
              `- **${related.name}** (${related.type}) — \`${related.id}\``,
            );
          }
          output.push('');
        }

        if (neighbors.relationships.length > 0) {
          output.push('## Relationships', '');
          for (const rel of neighbors.relationships) {
            output.push(formatRelationship(rel));
          }
          output.push('');
        }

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
    'Trace the dependency chain from a source entity, following depends_on, ' +
    'imports, and references edges. Optionally checks if a specific target ' +
    'entity is in the dependency tree.',
    {
      source_id: z.string().describe('UUID of the source entity to trace from'),
      target_id: z
        .string()
        .optional()
        .describe(
          'Optional UUID of a target entity. If provided, checks whether ' +
          'the target is in the dependency tree of the source.',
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

        const depQuery = findDependencyTree(source_id);
        const rows = await graph.query(depQuery.sql, depQuery.params);

        // Parse results — rows are entity-shaped records
        const depEntities: Array<{ id: string; name: string; type: string }> = [];
        for (const row of rows) {
          const r = row as Record<string, unknown>;
          if (r['id'] && r['name'] && r['type']) {
            depEntities.push({
              id: String(r['id']),
              name: String(r['name']),
              type: String(r['type']),
            });
          }
        }

        const output = [
          `# Dependency Trace`,
          '',
          `**Source:** ${sourceEntity.name} (\`${source_id}\`)`,
          `**Dependencies found:** ${depEntities.length}`,
          '',
        ];

        // Check target reachability
        if (target_id) {
          const targetEntity = await graph.getEntity(target_id);
          const targetName = targetEntity?.name ?? target_id;
          const found = depEntities.some((e) => e.id === target_id);

          output.push(
            `## Target Reachability`,
            '',
            `**Target:** ${targetName} (\`${target_id}\`)`,
            `**Reachable:** ${found ? '✅ Yes' : '❌ No'}`,
            '',
          );
        }

        // List dependency tree
        if (depEntities.length > 0) {
          output.push('## Dependency Tree', '');
          for (const dep of depEntities) {
            const isSelf = dep.id === source_id ? ' *(root)*' : '';
            output.push(`- **${dep.name}** (${dep.type}) — \`${dep.id}\`${isSelf}`);
          }
          output.push('');
        }

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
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
    'graph context. Builds a context prompt from the entity\'s properties, ' +
    'neighbors, and relationships, then calls the reasoning engine. ' +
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

        const context = entityContext(entity, await graph.getNeighbors(entity_id, 1));
        const apiKey = process.env['RECURRSIVE_LLM_API_KEY'];
        const text = apiKey ? await modelExplanation(entity, context, apiKey) : structuredExplanation(entity, context);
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
        const text = impactReport(answer.entity, answer.notes, await dependentsOf(graph, answer.entity));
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
    'Search the knowledge graph: the entities whose name, qualified name or description contains a term of the query, wherever in it and whatever its case ("analysis" finds runAnalysis). The closest first: a name that is the query, then names holding more of its terms, names that begin with it, shorter names; matches in a path or a description come last.',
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
