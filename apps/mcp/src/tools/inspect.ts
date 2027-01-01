/**
 * @module mcp/tools/inspect
 *
 * MCP tool definitions for entity inspection and impact analysis. Local: they
 * read the analysis run in this process by `analyze_here`.
 *
 * Provides five tools:
 * - `map_system_here` — The parts the project is made of and what each imports of the others
 * - `list_findings_here` — List analysis findings with optional severity filter
 * - `get_entity_here` — An entity's details and what it is connected to, a kind at a time
 * - `trace_entity_here` — What depends on an entity or what it depends on, and the chain that leads to another
 * - `explain_entity_here` — LLM-powered entity explanation (requires reasoning config)
 *
 * @packageDocumentation
 */

import { z } from 'zod';
import type { Entity, Finding } from '#core';
import { PRODUCT, OpportunityCategorySchema, RelationTypeSchema, SeveritySchema, placeName, plural, counted, ruleOfFinding } from '#core';
import { findingsWhere, HEALTH_DIMENSIONS, placesIn } from '#engine';
import { modelHere } from '#reasoning';
import { circleWords, dependence, type ExtendedGraphClient, mapWords, unnamedWords } from '#graph';
import { state } from '../state.js';
import { defineTool, errorResult, onThisMachine, type ErrorResult, textResult, type Toolbox } from '#tools';
import { fromAnalysis } from './result.js';
import { dependenceReport } from './impact.js';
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
async function entityNamed(graph: ExtendedGraphClient, word: string): Promise<Entity | ErrorResult> {
  const named = await graph.named(word);
  if (named.entity) return named.entity;
  const { says, candidates } = unnamedWords(word, named, '`list_entities_here` finds them');
  return errorResult([says, ...(candidates.length > 0 ? [''] : []), ...candidates.map((e) => `- **${e.qualified_name}** (${e.type}) — \`${e.id}\``)].join('\n'));
}

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all inspect tools with the MCP server.
 *
 * @param box - Where they are put.
 */
export function registerInspectTools(box: Toolbox): void {
  // ── list_findings_here ──────────────────────────────────────────────────────

  defineTool(
    box,
    'list_findings_here',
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
    fromAnalysis(async ({ limit, ...filter }, cache) => {
      try {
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
    }),
  );

  // ── map_system_here ─────────────────────────────────────────────────────────

  defineTool(
    box,
    'map_system_here',
    onThisMachine(),
    'How the project is made: its parts (its packages, or the folders of a single one), what each imports of the others and in how many files, ' +
    'and the circles among them with the files that close them. What imports comes first. Read it before changing code you do not know: it says ' +
    'where a thing belongs and what a change reaches. Any folder can be mapped the same way.',
    { within: z.string().min(1).optional().describe('A folder, by its path from the root of the project ("apps/server"): its own parts, with those outside it they are connected to. Default: the whole project') },
    fromAnalysis(async ({ within }) => {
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
    }),
  );

  // ── get_entity_here ─────────────────────────────────────────────────────────

  defineTool(
    box,
    'get_entity_here',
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
    fromAnalysis(async ({ entity: word, direction, relationship, limit, offset }) => {
      try {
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
    }),
  );

  // ── trace_entity_here ──────────────────────────────────────────────────

  defineTool(
    box,
    'trace_entity_here',
    onThisMachine(),
    'Follow what depends on an entity, directly and through others: what a change of it could affect (`direction` "in", the ' +
    'default); or what it depends on ("out"). With `to`, whether one leads to the other and by which shortest chain. Imports, ' +
    'package dependencies and model use are followed; calls between functions are not in the graph, so a function, class or ' +
    'endpoint is answered for the file that contains it, and the answer says so.',
    {
      entity: z.string().describe(`From which: ${ENTITY}`),
      direction: z.enum(['in', 'out']).optional().describe('"in": what depends on it (default). "out": what it depends on'),
      to: z.string().optional().describe('Another entity, named the same way: the shortest chain to it'),
    },
    fromAnalysis(async ({ entity: word, direction = 'in', to }) => {
      try {
        const graph = state.getGraph();
        const from = await entityNamed(graph, word);
        if ('isError' in from) return from;
        const other = to ? await entityNamed(graph, to) : null;
        if (other && 'isError' in other) return other;
        return textResult(dependenceReport(await dependence(graph, from, direction, other ? { to: other } : {}), direction, other ?? undefined));
      } catch (error) {
        return errorResult(`Could not follow what ${direction === 'out' ? `${word} depends on` : `depends on ${word}`}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
  );

  // ── explain_entity_here ─────────────────────────────────────────────────────

  defineTool(
    box,
    'explain_entity_here',
    onThisMachine('reads', 'reaches out'),
    'Use the LLM to explain what an entity does based on its knowledge ' +
    'graph context: its properties and its own relationships, the first ' +
    `${EXPLAINED_CONNECTIONS} of each kind. ` +
    `NOTE: Needs a language model, chosen with \`${PRODUCT.command} model\` or named in ${PRODUCT.setting('LLM_API_KEY')}.`,
    {
      entity: z.string().describe(`The entity to explain: ${ENTITY}`),
    },
    fromAnalysis(async ({ entity: word }) => {
      try {
        const graph = state.getGraph();
        const entity = await entityNamed(graph, word);
        if ('isError' in entity) return entity;

        const connections = await graph.connections(entity.id, { limit: EXPLAINED_CONNECTIONS });
        const model = await modelHere();
        const text = model
          ? await modelExplanation(entity, connections, model).catch((err: unknown) =>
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
    }),
  );
}
