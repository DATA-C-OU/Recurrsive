/**
 * @module @recurrsive/mcp/tools/analyze
 *
 * MCP tool definitions for Recurrsive analysis operations.
 *
 * Provides five tools:
 * - `analyze_project` — Run the full analysis pipeline on a project
 * - `get_opportunities` — List prioritized opportunities
 * - `get_opportunity_detail` — Deep dive into a single opportunity
 * - `query_graph` — Query the knowledge graph
 * - `get_health_score` — Get the system health score
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type {
  Opportunity,
  ProjectBrief,
  Entity,
  Relationship,
  Finding,
} from '@recurrsive/core';
import {
  OpportunityCategorySchema,
  SeveritySchema,
  OpportunityStatusSchema,
  EntityTypeSchema, plural } from '@recurrsive/core';
import { state, type AnalysisCache } from '../state.js';
import { computeHealthIndex, computeHealthScore, HEALTH_INDEX_EXPLANATION } from '../health.js';
import { buildReport, debateLine, debateRoundLines, debateSummary, readingLine } from '@recurrsive/presentation';
import { CATEGORY_DIMENSION, describeCoverage, isConclusive, type AnalysisCoverage, type ProductionSignals } from '@recurrsive/engine';
import { CLOSED_STATUSES, rankingOf } from '@recurrsive/opportunities';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format an opportunity into a compact summary string.
 *
 * @param opp - The opportunity to format.
 * @returns A multi-line text summary.
 */
function formatOpportunitySummary(opp: Opportunity): string {
  return [
    `## ${opp.title}`,
    `- **ID:** ${opp.id}`,
    `- **Type:** ${opp.type}`,
    `- **Category:** ${opp.category}`,
    `- **Severity:** ${opp.severity}`,
    `- **Confidence:** ${(opp.confidence * 100).toFixed(0)}%`,
    `- **Status:** ${opp.status}`,
    `- **Effort:** ${opp.effort.t_shirt}`,
    `- **Risk Level:** ${opp.risk.level}`,
    '',
    `**Problem:** ${opp.problem}`,
    '',
    `**Recommendation:** ${opp.recommendation}`,
    '',
    `**Expected Impact:** ${opp.expected_impact.summary}`,
  ].join('\n');
}

/** Each dimension of the health index, with the open opportunities behind it. */
function computeMaturityScores(
  findings: readonly Finding[],
  opportunities: Opportunity[],
  coverage: AnalysisCoverage,
): Array<{ dimension: string; score: number | null; level: string | null; issueCount: number; rules: { run: number; total: number }; topRisks: string[] }> {
  return computeHealthIndex(findings, coverage).dimensions.map((d) => {
    const open = opportunities.filter((o) => CATEGORY_DIMENSION[o.category] === d.dimension && !CLOSED_STATUSES.has(o.status));
    const topRisks = open.filter((o) => o.severity === 'critical' || o.severity === 'high').slice(0, 3).map((o) => o.title);
    return { dimension: d.dimension, score: d.score, level: d.level, issueCount: d.findings, rules: d.rules, topRisks };
  });
}

/**
 * What the analysis checked, said wherever a number computed from findings is
 * given. Nothing when every rule ran; a warning first when an analyzer failed.
 */
function coverageLines(coverage: AnalysisCoverage): string[] {
  if (coverage.complete) return [];
  const lines: string[] = [];
  if (!isConclusive(coverage)) {
    lines.push(
      '## The analysis is incomplete',
      '',
      ...coverage.failed.map((f) => `- Analyzer \`${f.id}\` failed: ${f.error}`),
      '',
      'What these analyzers would have found is unknown: the absence of their findings says nothing, and the numbers below leave them out.',
      '',
    );
  }
  lines.push(`**Rules:** ${describeCoverage(coverage)}`, '');
  return lines;
}

// ---------------------------------------------------------------------------
// Tool Registration
// ---------------------------------------------------------------------------

/**
 * Register all analysis tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerAnalyzeTools(server: McpServer): void {
  /** What the explanation step did. */
  function explanationLines(e: NonNullable<AnalysisCache['explanations']>): string[] {
    return [
      '## Explanations',
      '',
      `${e.explained} written${e.model ? ` by ${e.model}` : ''}, ${e.reused} reused (unchanged since they were written), ${e.failed} failed, of ${e.considered} open ${e.considered === 1 ? 'opportunity' : 'opportunities'}.`,
      ...(e.usage ? [`The model read ${plural(e.usage.input_tokens, 'token')} and wrote ${e.usage.output_tokens}.`] : []),
      ...(e.error ? [`First failure: ${e.error}`] : []),
      ...[debateSummary(e.debate)].filter((x): x is string => x !== null),
      ...(e.brief?.status === 'failed' ? [`The brief was not written: ${e.brief.error ?? 'no reason given'}.`] : []),
      'Read one with get_opportunity_detail.',
    ];
  }

  /** The model's brief of the analysis: where to start, likely noise, what drives the health index. */
  function briefLines(b: ProjectBrief, opportunities: readonly Opportunity[]): string[] {
    const titled = (id: string) => opportunities.find((o) => o.id === id)?.title ?? id;
    return [
      '## Brief',
      '',
      `_Written by a language model (${b.model}) on ${b.generated_at} from this analysis: the rule engine's numbers and the explanations read together. It changes no number or rank._`,
      '',
      b.summary,
      '',
      '**Start with:**',
      '',
      ...b.start_with.map((i, n) => `${n + 1}. ${titled(i.opportunity_id)} (\`${i.opportunity_id}\`): ${i.why}`),
      ...(b.likely_noise.length > 0 ? ['', '**Probably noise here:**', '', ...b.likely_noise.map((i) => `- ${titled(i.opportunity_id)} (\`${i.opportunity_id}\`): ${i.why}`)] : []),
      '',
      `**Health score:** ${b.health}`,
    ];
  }

  /** What the production read found, or why it failed. */
  function productionLines(p: ProductionSignals): string[] {
    if (!p.ok) return ['## Production', '', `Not read: ${p.error} The analysis ran without production evidence.`];
    const firing = p.alerts.filter((a) => a.firing).map((a) => a.name);
    return [
      '## Production',
      '',
      `${p.series_count} series read from ${p.source} at ${p.read_at}.`,
      `- **Alerts firing:** ${p.alerts.length === 0 ? 'no alert series' : firing.length > 0 ? firing.join(', ') : `none of ${p.alerts.length}`}`,
      `- **AI spend, last 24 h:** ${p.ai_spend ? `$${p.ai_spend.usd.toFixed(2)} (measured by the service: ${p.ai_spend.series.join(' + ')})` : 'no AI cost series'}`,
    ];
  }

  // ── analyze_project ────────────────────────────────────────────────────

  server.tool(
    'analyze_project',
    'Run the Recurrsive analysis pipeline in this MCP process on a project directory of this machine: ' +
    'extracts code facts, builds the knowledge graph, runs the analyzers and ranks the opportunities. ' +
    'The other local tools read this run. Nothing leaves this machine unless include_reasoning sends the open ' +
    'opportunities (their evidence and a few lines of code at their first locations) to an LLM, or metrics_url reads the deployment\'s metrics.',
    {
      path: z.string().describe('Absolute path to the project directory to analyze'),
      analyzers: z
        .array(z.string())
        .optional()
        .describe('Optional list of analyzer IDs to run. Omit to run all analyzers.'),
      include_reasoning: z
        .boolean()
        .optional()
        .describe(
          'Whether to add LLM-written explanations to every open opportunity (the findings and ranking ' +
          'do not change; an explanation whose evidence is unchanged since the previous run is reused). ' +
          'Requires the RECURRSIVE_LLM_API_KEY env var. Defaults to false.',
        ),
      metrics_url: z
        .string()
        .url()
        .optional()
        .describe(
          "URL of the deployment's Prometheus metrics (often /metrics), read before the analysis as runtime evidence: " +
          'firing alerts and the measured AI spend are reported, and the impact a measured series bounds is quantified. ' +
          'A token, if needed, comes from the RECURRSIVE_METRICS_TOKEN env var.',
        ),
    },
    async ({ path, analyzers, include_reasoning, metrics_url }) => {
      try {
        // Initialize if needed or if project changed
        if (!state.isInitialized() || state.getProjectPath() !== path) {
          await state.dispose();
          await state.initialize(path);
        }

        const cache = await state.runAnalysis(analyzers, include_reasoning ?? false, metrics_url);

        // The one report's model: open opportunities in rank order, closed ones counted apart
        const input = state.reportInput();
        const report = input ? buildReport(input) : null;
        const closedCount = report ? Object.values(report.opportunities.closed).reduce((a, b) => a + b, 0) : 0;
        const summary = [
          `# Analysis Complete`,
          '',
          `**Project:** ${path}`,
          `**Duration:** ${(cache.durationMs / 1000).toFixed(1)}s`,
          `**Findings:** ${cache.findings.length}`,
          `**Opportunities:** ${report ? `${report.opportunities.open.length} open${closedCount > 0 ? ` (${closedCount} closed: validated, rejected or archived)` : ''}` : cache.opportunities.length}`,
          `**Analyzed at:** ${cache.analyzedAt}`,
          ...(cache.production ? ['', ...productionLines(cache.production)] : []),
          ...(cache.explanations ? ['', ...explanationLines(cache.explanations)] : []),
          ...(cache.brief ? ['', ...briefLines(cache.brief, cache.opportunities)] : []),
          ...(cache.suppressions && (cache.suppressions.applied + cache.suppressions.unused.length + cache.suppressions.invalid.length) > 0
            ? ['', '## Suppressions', '',
              `${plural(cache.suppressions.applied, 'location')} suppressed in the repository (recurrsive-ignore comments, .recurrsiveignore).`,
              ...cache.suppressions.invalid.map((i) => `- Not applied: ${i}`),
              ...(cache.suppressions.unused.length > 0 ? [`- Matching nothing any more (remove them): ${cache.suppressions.unused.join(', ')}`] : [])]
            : []),
          '',
          '## Finding Summary by Category',
          '',
        ];

        // Group findings by category
        const findingsByCategory = new Map<string, number>();
        for (const finding of cache.findings) {
          const count = findingsByCategory.get(finding.category) ?? 0;
          findingsByCategory.set(finding.category, count + 1);
        }
        for (const [category, count] of findingsByCategory.entries()) {
          summary.push(`- **${category}:** ${plural(count, 'finding')}`);
        }

        if (report && report.opportunities.open.length > 0) {
          summary.push('', '## Top open opportunities', '');
          for (const opp of report.opportunities.open.slice(0, 5)) {
            summary.push(`${opp.ranking.rank}. [${opp.severity.toUpperCase()}] ${opp.title} (${opp.category})`);
          }
          summary.push('', 'Every one, in detail: the `recurrsive://report/latest` resource.');
        }

        // Compute health score
        const health = computeHealthScore(cache.findings);
        summary.push('', `## Health index: ${health}/100${cache.coverage.complete ? '' : ' (from the rules that ran)'}`, '', HEALTH_INDEX_EXPLANATION, '', ...coverageLines(cache.coverage));

        return {
          content: [{ type: 'text' as const, text: summary.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Analysis failed: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── get_opportunities ──────────────────────────────────────────────────

  server.tool(
    'get_opportunities',
    'Get prioritized improvement opportunities from the most recent analysis. ' +
    'Opportunities are ranked by priority = weight(severity) × confidence × ' +
    '(1 + log2(occurrences)) ÷ √max(1, effort hours); closed ones (validated, rejected, archived) rank last.',
    {
      category: z
        .string()
        .optional()
        .describe(
          'Filter by category: architecture, performance, security, cost, ' +
          'ai_quality, reliability, ux, accessibility, privacy, compliance, ' +
          'developer_experience, product, data, documentation, infrastructure',
        ),
      severity: z
        .string()
        .optional()
        .describe('Filter by severity: critical, high, medium, low, info'),
      top_n: z
        .number()
        .optional()
        .describe('Maximum number of opportunities to return (default: 10)'),
      status: z
        .string()
        .optional()
        .describe(
          'Filter by status: proposed, accepted, rejected, in_progress, ' +
          'implemented, validated, archived',
        ),
    },
    async ({ category, severity, top_n, status }) => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        const manager = state.getOpportunities();

        // Build typed filters
        const filters: {
          category?: ReturnType<typeof OpportunityCategorySchema.parse>;
          severity?: ReturnType<typeof SeveritySchema.parse>;
          status?: ReturnType<typeof OpportunityStatusSchema.parse>;
        } = {};

        if (category !== undefined) {
          const parsed = OpportunityCategorySchema.safeParse(category);
          if (parsed.success) {
            filters.category = parsed.data;
          }
        }
        if (severity !== undefined) {
          const parsed = SeveritySchema.safeParse(severity);
          if (parsed.success) {
            filters.severity = parsed.data;
          }
        }
        if (status !== undefined) {
          const parsed = OpportunityStatusSchema.safeParse(status);
          if (parsed.success) {
            filters.status = parsed.data;
          }
        }

        const opportunities = manager.list(
          Object.keys(filters).length > 0 ? filters : undefined,
        );

        const limit = top_n ?? 10;
        const limited = opportunities.slice(0, limit);

        if (limited.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No opportunities match the specified filters.',
            }],
          };
        }

        const output = [
          `# Opportunities (${limited.length} of ${opportunities.length} total)`,
          '',
        ];

        for (const opp of limited) {
          output.push(formatOpportunitySummary(opp));
          output.push('', '---', '');
        }

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to get opportunities: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── get_opportunity_detail ─────────────────────────────────────────────

  server.tool(
    'get_opportunity_detail',
    'Get the full detail of a specific opportunity including evidence, ' +
    'impact assessment, validation plan, and rollback plan.',
    {
      id: z.string().describe('UUID of the opportunity to retrieve'),
    },
    async ({ id }) => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        const opp = state.getOpportunities().get(id);
        if (!opp) {
          return {
            content: [{
              type: 'text' as const,
              text: `Opportunity not found: ${id}`,
            }],
            isError: true,
          };
        }

        const detail = [
          `# ${opp.title}`,
          '',
          `**ID:** ${opp.id}`,
          `**Type:** ${opp.type}`,
          `**Category:** ${opp.category}`,
          `**Severity:** ${opp.severity}`,
          `**Status:** ${opp.status}`,
          `**Confidence:** ${(opp.confidence * 100).toFixed(0)}%`,
          `**Created:** ${opp.created_at}`,
          `**Updated:** ${opp.updated_at}`,
          '',
          '## Problem',
          '',
          opp.problem,
          '',
          '## Recommendation',
          '',
          opp.recommendation,
          '',
          '## Evidence',
          '',
        ];

        for (const ev of opp.evidence) {
          detail.push(
            `### ${ev.type} evidence (confidence: ${(ev.confidence * 100).toFixed(0)}%)`,
            '',
            ev.description,
            '',
            `- **Source:** ${ev.source}`,
            `- **Collected:** ${ev.collected_at}`,
            `- **Related entities:** ${ev.entity_ids.join(', ') || 'none'}`,
            '',
          );
        }

        detail.push(
          '## Expected Impact',
          '',
          `**Summary:** ${opp.expected_impact.summary}`,
          '',
        );

        if (opp.expected_impact.metrics.length > 0) {
          detail.push('**Metrics:**', '');
          for (const m of opp.expected_impact.metrics) {
            const parts = [`- **${m.name}**`];
            if (m.current_value !== undefined) parts.push(`current: ${String(m.current_value)}`);
            if (m.expected_value !== undefined) parts.push(`expected: ${String(m.expected_value)}`);
            if (m.change_percent !== undefined) parts.push(`change: ${m.change_percent}%`);
            detail.push(parts.join(', '));
          }
          detail.push('');
        }

        if (opp.expected_impact.affected_services.length > 0) {
          detail.push(`**Affected Services:** ${opp.expected_impact.affected_services.join(', ')}`, '');
        }

        if (opp.expected_impact.business_value) {
          detail.push(`**Business Value:** ${opp.expected_impact.business_value}`, '');
        }

        detail.push(
          '## Effort Estimate',
          '',
          `- **T-shirt size:** ${opp.effort.t_shirt}`,
        );
        if (opp.effort.estimated_hours !== undefined) {
          detail.push(`- **Estimated hours:** ${opp.effort.estimated_hours}`);
        }
        if (opp.effort.estimated_days !== undefined) {
          detail.push(`- **Estimated days:** ${opp.effort.estimated_days}`);
        }
        if (opp.effort.skills_required.length > 0) {
          detail.push(`- **Skills required:** ${opp.effort.skills_required.join(', ')}`);
        }
        if (opp.effort.dependencies.length > 0) {
          detail.push(`- **Dependencies:** ${opp.effort.dependencies.join(', ')}`);
        }
        detail.push('');

        detail.push(
          '## Risk Assessment',
          '',
          `- **Level:** ${opp.risk.level}`,
          `- **Description:** ${opp.risk.description}`,
          '',
        );
        if (opp.risk.mitigations.length > 0) {
          detail.push('**Mitigations:**', '');
          for (const m of opp.risk.mitigations) {
            detail.push(`- ${m}`);
          }
          detail.push('');
        }

        detail.push(
          '## Validation Plan',
          '',
        );
        for (const step of opp.validation.steps) {
          detail.push(`- [${step.type}] ${step.description}${step.duration ? ` (${step.duration})` : ''}`);
        }
        detail.push('');
        if (opp.validation.success_criteria.length > 0) {
          detail.push('**Success Criteria:**', '');
          for (const c of opp.validation.success_criteria) {
            detail.push(`- ${c}`);
          }
          detail.push('');
        }

        detail.push(
          '## Rollback Plan',
          '',
          `- **Strategy:** ${opp.rollback.strategy}`,
        );
        if (opp.rollback.estimated_duration) {
          detail.push(`- **Estimated duration:** ${opp.rollback.estimated_duration}`);
        }
        if (opp.rollback.data_impact) {
          detail.push(`- **Data impact:** ${opp.rollback.data_impact}`);
        }
        detail.push('');
        if (opp.rollback.steps.length > 0) {
          detail.push('**Steps:**', '');
          for (const step of opp.rollback.steps) {
            detail.push(`1. ${step}`);
          }
          detail.push('');
        }

        // Source locations
        if (opp.locations.length > 0) {
          detail.push('## Source Locations', '');
          for (const loc of opp.locations) {
            const lineRange = loc.start_line
              ? `:${loc.start_line}${loc.end_line ? `-${loc.end_line}` : ''}`
              : '';
            detail.push(`- \`${loc.file}${lineRange}\``);
          }
          detail.push('');
        }

        // Related opportunities
        if (opp.related.length > 0) {
          detail.push(`## Related Opportunities`, '', `IDs: ${opp.related.join(', ')}`, '');
        }

        // How it was found: one deterministic rule; the model only explains
        detail.push(
          '## How it was found',
          '',
          `- **Rule:** ${opp.tags?.[0] ?? opp.reasoning.proposer.replace(/^rule:/, '')}`,
          ...(opp.reasoning.reasoning_trace ? [`- **Detection basis:** ${opp.reasoning.reasoning_trace}`] : []),
          '',
        );

        // Where it ranks: the rule engine's formula with this opportunity's numbers
        const r = rankingOf(state.getOpportunities().list()).get(opp.id);
        if (r) {
          detail.push(
            '## Priority',
            '',
            r.rank !== null
              ? `Rank ${r.rank} of ${r.of} open, score ${r.score.toFixed(2)}: ${opp.severity} severity weight ${r.severity_weight} × confidence ${Math.round(r.confidence * 100)}% × (1 + log2 ${r.occurrences} occurrence${r.occurrences === 1 ? '' : 's'}) / √${r.effort_hours} h of effort = ${r.priority.toFixed(2)}.`
              : 'Not ranked: decided opportunities need no more work, so they rank below every open one.',
            '',
          );
        }

        const failure = state.getAnalysisCache()?.explanations?.failures?.find((f) => f.opportunity_id === opp.id);
        if (!opp.explanation && failure) {
          detail.push('## Explanation', '', `Not written: the model's explanation failed (${failure.error}). Analysing again with include_reasoning tries again.`, '');
        }
        if (opp.explanation) {
          detail.push(
            '## Explanation',
            '',
            `_Written by a language model (${opp.explanation.model}) on ${opp.explanation.generated_at} from the evidence above; it changes no score, rank, effort or impact._`,
            '',
            opp.explanation.summary,
            '',
            ...(opp.explanation.findings.length > 0
              ? [`**Findings checked** (${opp.explanation.findings.length} of ${plural(opp.locations.length, 'location')}, those whose code the model read):`, '',
                ...opp.explanation.findings.flatMap((f) => {
                  const debate = debateLine(f);
                  return [`- ${readingLine(f)}${debate ? ` _${debate}_` : ''}`, ...(f.debate ? debateRoundLines(f.debate).map((l) => `  ${l}`) : [])];
                }), '']
              : []),
            `**Priority here:** ${opp.explanation.priority}`,
            '',
            `**Effort here:** ${opp.explanation.effort}`,
            '',
            '**Fix plan:**',
            '',
            ...opp.explanation.steps.map((s, i) => `${i + 1}. ${s}`),
            '',
            ...(opp.explanation.caveats.length > 0 ? ['**Caveats:**', '', ...opp.explanation.caveats.map((c) => `- ${c}`), ''] : []),
          );
        }

        return {
          content: [{ type: 'text' as const, text: detail.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to get opportunity detail: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── query_graph ────────────────────────────────────────────────────────

  server.tool(
    'query_graph',
    'Query the Recurrsive knowledge graph: an entity type (file, module, function, class, endpoint, model, ' +
    'dependency, pipeline, infrastructure_resource) lists those entities with their relationships; any other text ' +
    'matches entity names, qualified names and descriptions as a substring.',
    {
      query: z
        .string()
        .describe(
          'An entity type name (e.g. "function", "endpoint", "model") or text to find in entity names, ' +
          'such as "auth" or "server.ts"',
        ),
      entity_type: z
        .string()
        .optional()
        .describe('Optional explicit entity type filter'),
      limit: z
        .number()
        .optional()
        .describe('Maximum results to return (default: 20)'),
    },
    async ({ query, entity_type, limit }) => {
      try {
        if (!state.isInitialized()) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has been run yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        const graph = state.getGraph();
        const maxResults = limit ?? 20;

        // Try to interpret query as an entity type
        const entityTypeParse = EntityTypeSchema.safeParse(
          entity_type ?? query.toLowerCase().replace(/\s+/g, '_'),
        );

        let entities: Entity[] = [];
        let relationships: Relationship[] = [];

        if (entityTypeParse.success) {
          // Direct entity type query
          entities = await graph.getEntities(entityTypeParse.data);
          entities = entities.slice(0, maxResults);

          // Gather relationships for found entities
          const relSets = await Promise.all(
            entities.slice(0, 10).map((e) => graph.getRelationships(e.id, 'both')),
          );
          relationships = relSets.flat().slice(0, maxResults);
        } else {
          // Fallback: search across all entity types by name pattern
          const stats = await graph.getStats();
          const allTypes = Object.keys(stats.entityCountsByType);

          for (const typeStr of allTypes) {
            const typeParse = EntityTypeSchema.safeParse(typeStr);
            if (!typeParse.success) continue;

            const typeEntities = await graph.getEntities(typeParse.data);
            const matching = typeEntities.filter(
              (e) =>
                e.name.toLowerCase().includes(query.toLowerCase()) ||
                e.qualified_name.toLowerCase().includes(query.toLowerCase()) ||
                (e.description ?? '').toLowerCase().includes(query.toLowerCase()),
            );
            entities.push(...matching);

            if (entities.length >= maxResults) break;
          }

          entities = entities.slice(0, maxResults);
        }

        if (entities.length === 0) {
          return {
            content: [{
              type: 'text' as const,
              text: `No entities found matching query: "${query}"`,
            }],
          };
        }

        const output = [
          `# Graph Query Results`,
          '',
          `**Query:** ${query}`,
          `**Results:** ${plural(entities.length, 'entity', 'entities')}`,
          '',
        ];

        for (const entity of entities) {
          output.push(
            `## ${entity.name}`,
            '',
            `- **Type:** ${entity.type}`,
            `- **Qualified Name:** ${entity.qualified_name}`,
          );
          if (entity.description) {
            output.push(`- **Description:** ${entity.description}`);
          }
          if (entity.source_location?.file) {
            const loc = entity.source_location;
            const lineRange = loc.start_line
              ? `:${loc.start_line}${loc.end_line ? `-${loc.end_line}` : ''}`
              : '';
            output.push(`- **Location:** \`${loc.file}${lineRange}\``);
          }
          output.push(`- **Source:** ${entity.source}`);
          output.push(`- **Tags:** ${entity.tags.join(', ') || 'none'}`);
          output.push('');
        }

        if (relationships.length > 0) {
          output.push('## Relationships', '');
          for (const rel of relationships.slice(0, 20)) {
            output.push(
              `- \`${rel.source_id}\` —[**${rel.type}**]→ \`${rel.target_id}\`` +
              ` (confidence: ${(rel.confidence * 100).toFixed(0)}%)`,
            );
          }
          output.push('');
        }

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Graph query failed: ${message}` }],
          isError: true,
        };
      }
    },
  );

  // ── get_health_score ───────────────────────────────────────────────────

  server.tool(
    'get_health_score',
    'Get the overall health score and per-dimension maturity assessment ' +
    'for the analyzed project. Returns a score from 0–100 with dimension ' +
    'breakdowns and top risks.',
    {},
    async () => {
      try {
        // A number needs an analysis that finished: one that failed after setup left nothing to score
        const cache = state.isInitialized() ? state.getAnalysisCache() : null;
        if (!cache) {
          return {
            content: [{
              type: 'text' as const,
              text: 'No analysis has completed yet. Use the "analyze_project" tool first.',
            }],
          };
        }

        const opportunities = state.getOpportunities().list();
        const stats = await state.getGraph().getStats();
        const findings = cache.findings;
        const coverage = cache.coverage;
        const health = computeHealthScore(findings);
        const maturity = computeMaturityScores(findings, opportunities, coverage);

        const output = [
          `# Health index: ${health}/100${coverage.complete ? '' : ' (from the rules that ran)'}`,
          '',
          HEALTH_INDEX_EXPLANATION,
          '',
          ...coverageLines(coverage),
          `**Project:** ${state.getProjectInfo().name}`,
          `**Total Entities:** ${stats.totalEntities}`,
          `**Total Relationships:** ${stats.totalRelationships}`,
          `**Open Opportunities:** ${opportunities.filter((o: Opportunity) => !CLOSED_STATUSES.has(o.status)).length}`,
          `**Open Risks:** ${opportunities.filter((o: Opportunity) => o.type === 'risk' && !CLOSED_STATUSES.has(o.status)).length}`,
          '',
          '## Maturity by Dimension',
          '',
          '| Dimension | Score | Level | Findings | Rules run | Top open risks |',
          '| --- | --- | --- | --- | --- | --- |',
        ];

        for (const dim of maturity) {
          const risks = dim.topRisks.length > 0 ? dim.topRisks.join('; ') : '—';
          // None of its rules ran: not measured, which is not 100
          output.push(dim.score === null
            ? `| ${dim.dimension} | not measured | — | — | 0 of ${dim.rules.total} | ${risks} |`
            : `| ${dim.dimension} | ${dim.score}/100 | ${dim.level} | ${dim.issueCount} | ${dim.rules.run} of ${dim.rules.total} | ${risks} |`);
        }

        output.push('');

        // Top risks overall
        const topRisks = opportunities
          .filter((o: Opportunity) => o.type === 'risk' && !CLOSED_STATUSES.has(o.status))
          .slice(0, 5);

        if (topRisks.length > 0) {
          output.push('## Top Risks', '');
          for (const risk of topRisks) {
            output.push(
              `- [**${risk.severity.toUpperCase()}**] ${risk.title} (${risk.category})`,
            );
          }
          output.push('');
        }

        // Graph composition summary
        output.push('## Knowledge Graph Composition', '');
        const sortedTypes = Object.entries(stats.entityCountsByType)
          .sort(([, a], [, b]) => b - a);
        for (const [entityType, count] of sortedTypes) {
          output.push(`- **${entityType}:** ${count}`);
        }
        output.push('');

        return {
          content: [{ type: 'text' as const, text: output.join('\n') }],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text' as const, text: `Failed to get health score: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
