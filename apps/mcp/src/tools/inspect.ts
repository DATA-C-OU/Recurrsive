/**
 * @module @recurrsive/mcp/tools/inspect
 *
 * MCP tool definitions for entity inspection and impact analysis. Local: they
 * read the analysis run in this process by `analyze_project`.
 *
 * Provides seven tools:
 * - `map_system` — The parts the project is made of and what each imports of the others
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
import type { Entity, Finding } from '@recurrsive/core';
import { EntityTypeSchema, OpportunityCategorySchema, RelationTypeSchema, SeveritySchema, placeName, plural, counted, ruleOfFinding } from '@recurrsive/core';
import { findingsWhere, HEALTH_DIMENSIONS, placesIn } from '@recurrsive/engine';
import { circleWords, type ExtendedGraphClient, mapWords } from '@recurrsive/graph';
import { state } from '../state.js';
import { noAnalysisResult } from './result.js';
import { defineTool, onThisMachine } from './define.js';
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
/** A finding in a listing; asked where, its places there, and how many it has elsewhere. */
function formatFindingSummary(finding: Finding, path?: string): string {
  const lines = [
    `## ${finding.title}`,
    `- **ID:** ${finding.id}`,
    `- **Rule:** ${ruleOfFinding(finding)}`,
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

  const there = placesIn(finding, path);
  if (there.length > 0) {
    const elsewhere = finding.locations.length - there.length;
    lines.push('', elsewhere > 0 ? `**Locations there** (it has ${plural(elsewhere, 'more place')} elsewhere):` : '**Locations:**');
    for (const loc of there) lines.push(`- \`${placeName(loc)}\``);
  }

  return lines.join('\n');
}

/** How a tool takes an entity. */
const ENTITY = 'its path ("src/auth.ts"), its qualified name ("src/auth.ts#login"), its name when only one entity has it, or its id';

/** The entity a word names, or what to tell the agent when it names none or could mean several. */
async function entityNamed(graph: ExtendedGraphClient, word: string): Promise<Entity | { content: Array<{ type: 'text'; text: string }>; isError: true }> {
  const { entity, candidates, more } = await graph.named(word);
  if (entity) return entity;
  const text = candidates.length === 0
    ? `Entity not found: ${word}. Name it by its path, its qualified name or its id; \`search_graph\` finds them.`
    : [`"${word}" could be any of ${more ? 'more than ' : ''}${plural(candidates.length, 'entity', 'entities')}. Ask again with the qualified name or the id of one:`, '',
       ...candidates.map((e) => `- **${e.qualified_name}** (${e.type}) — \`${e.id}\``)].join('\n');
  return { content: [{ type: 'text' as const, text }], isError: true };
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
    onThisMachine(),
    'List analysis findings from the most recent analysis run. ' +
    'Findings are the rules\' observations, one per rule and place; each rule\'s findings are grouped, ' +
    'deterministically, into one opportunity. Ask by severity, category, health dimension, rule, or where: ' +
    'give `path` a file or a directory to learn what was found there, before changing it.',
    {
      severity: SeveritySchema.optional().describe('Only findings of this severity'),
      category: OpportunityCategorySchema.optional().describe('Only findings of this category'),
      dimension: z.enum(HEALTH_DIMENSIONS).optional().describe('Only the findings a health dimension\'s score is computed from (those in the categories it covers)'),
      analyzer: z.string().min(1).max(100).optional().describe('Only the findings of this analyzer, by its ID (e.g. "architecture")'),
      rule: z.string().min(1).max(100).optional().describe('Only the findings of this rule, by its ID (e.g. "architecture.complex-function"): what its opportunity is made of'),
      path: z.string().min(1).max(500).optional().describe('Only findings with a place whose path contains this text: a file ("src/billing/invoice.ts") or a directory ("src/billing")'),
      limit: z.number().int().min(1).optional().describe('Maximum number of findings to return (default: 20)'),
    },
    async ({ limit, ...filter }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const cache = state.getAnalysisCache();
        if (!cache) {
          return noAnalysisResult();
        }

        // The one filter and the one order every surface lists findings by. A value outside a filter's
        // vocabulary never reaches here: the tool's schema refuses it
        const findings = findingsWhere(cache.findings, filter);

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
          `# Analysis Findings (${counted(limited.length)} of ${counted(findings.length)} total)`,
          '',
        ];

        for (const finding of limited) {
          output.push(formatFindingSummary(finding, filter.path));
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

  // ── map_system ─────────────────────────────────────────────────────────

  defineTool(
    server,
    'map_system',
    onThisMachine(),
    'How the project is made: its parts (its packages, or the folders of a single one), what each imports of the others and in how many files, ' +
    'and the circles among them with the files that close them. What imports comes first. Read it before changing code you do not know: it says ' +
    'where a thing belongs and what a change reaches. Any folder can be mapped the same way.',
    { within: z.string().min(1).optional().describe('A folder, by its path from the root of the project ("apps/server"): its own parts, with those outside it they are connected to. Default: the whole project') },
    async ({ within }) => {
      if (!state.isInitialized()) return noAnalysisResult();
      try {
        const map = await state.getGraph().map(within?.replace(/^\/+|\/+$/g, '') ?? null);
        if (map.parts.length === 0) {
          return { content: [{ type: 'text' as const, text: within === undefined
            ? `No map: ${map.unread > 0 ? `the project's ${plural(map.unread, 'source file')} are in languages whose imports are not read` : 'the project has no source files'}.`
            : `The latest analysis found no source file in "${within}". Name a folder by its path from the root of the project.` }] };
        }
        const circles = circleWords(map);
        return { content: [{ type: 'text' as const, text: [
          `# ${within === undefined ? 'The parts of the project' : `The parts of ${within}`}, what imports first`,
          '',
          ...mapWords(map).flatMap((p) => [`- **${p.path}** (${p.is})`, ...(p.imports ? [`  - imports, by how many of its files: ${p.imports}`] : [])]),
          ...(circles.length > 0 ? ['', '## Circles', '', ...map.circles.map((c) => `- ${c.join(', ')} import each other round in a circle`), '', 'Without these imports there would be none:', '', ...circles.map((c) => `- ${c}`)] : []),
          ...(map.unread > 0 ? ['', `${plural(map.unread, 'source file')} in languages whose imports are not read: not on the map.`] : []),
          '', 'Tests and scripts are not on it. `path/*` is what is left of a folder whose larger folders are parts of their own.',
        ].join('\n') }] };
      } catch (error) {
        return { content: [{ type: 'text' as const, text: `Failed to map the system: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
      }
    },
  );

  // ── get_entity ─────────────────────────────────────────────────────────

  defineTool(
    server,
    'get_entity',
    onThisMachine(),
    'Get one entity of the knowledge graph: its properties, where it is, and its own relationships a kind at a time ' +
    '("Imported by", "Contains"), each with how many there are and a page of the entities at the other end, by path ' +
    'or qualified name.',
    {
      entity: z.string().describe(`The entity to retrieve: ${ENTITY}`),
      direction: z.enum(['out', 'in']).optional().describe('Only relationships from the entity ("out": what it imports, contains) or to it ("in": what imports it)'),
      relationship: RelationTypeSchema.optional().describe('Only relationships of this type'),
      limit: z.number().int().min(1).max(200).optional().describe('Connections of each kind to list (default 20)'),
      offset: z.number().int().min(0).optional().describe('Connections of each kind to skip first (default 0)'),
    },
    async ({ entity: word, direction, relationship, limit, offset }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const entity = await entityNamed(graph, word);
        if ('isError' in entity) return entity;

        const connections = await graph.connections(entity.id, {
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
    onThisMachine(),
    'What an entity depends on, directly and through others: the files it imports, the packages and models it uses, ' +
    'followed transitively, the nearest first. With a target, says whether it depends on that one and by which ' +
    'shortest chain. Calls between functions are not extracted, so a function, class or endpoint is answered for the ' +
    'file that contains it, and the answer says so.',
    {
      entity: z.string().describe(`The entity to trace from: ${ENTITY}`),
      target: z.string().optional().describe('Another entity, named the same way: whether the first depends on it, and the shortest chain between them'),
    },
    async ({ entity: word, target: targetWord }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();

        const sourceEntity = await entityNamed(graph, word);
        if ('isError' in sourceEntity) return sourceEntity;
        const source = await answeredFor(graph, sourceEntity);
        if (typeof source === 'string') return { content: [{ type: 'text' as const, text: source }] };
        const asked = targetWord ? await entityNamed(graph, targetWord) : null;
        if (asked && 'isError' in asked) return asked;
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
    onThisMachine('reads', 'reaches out'),
    'Use the LLM to explain what an entity does based on its knowledge ' +
    'graph context: its properties and its own relationships, the first ' +
    `${EXPLAINED_CONNECTIONS} of each kind. ` +
    'NOTE: Requires RECURRSIVE_LLM_API_KEY environment variable to be set.',
    {
      entity: z.string().describe(`The entity to explain: ${ENTITY}`),
    },
    async ({ entity: word }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const entity = await entityNamed(graph, word);
        if ('isError' in entity) return entity;

        const connections = await graph.connections(entity.id, { limit: EXPLAINED_CONNECTIONS });
        const apiKey = process.env['RECURRSIVE_LLM_API_KEY'];
        const text = apiKey
          ? await modelExplanation(entity, connections, apiKey).catch((err: unknown) =>
              structuredExplanation(entity, connections, `the model gave none that holds (${err instanceof Error ? err.message : String(err)})`))
          : structuredExplanation(entity, connections);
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
    onThisMachine(),
    'List what depends on an entity in the knowledge graph: the files that import a file or module, and the files and ' +
    'manifests that use a dependency or a model, followed transitively. Calls between functions are not extracted, so ' +
    'for a function, class or endpoint the tool analyzes the file that contains it, and says so.',
    {
      entity: z.string().describe(`The entity (a file, module, dependency or model; a function, class or endpoint is answered for its file): ${ENTITY}`),
    },
    async ({ entity: word }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const asked = await entityNamed(graph, word);
        if ('isError' in asked) return asked;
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
    onThisMachine(),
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
          if (entity.source_location?.file) lines.push(`- **Location:** ${placeName({ ...entity.source_location, file: entity.source_location.file })}`);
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
