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
  Finding,
} from '@recurrsive/core';
import { OpportunityCategorySchema, SeveritySchema, OpportunityStatusSchema, EntityTypeSchema, appendAll, OPPORTUNITY_KINDS, formatRunTime, placeName, plural, counted } from '@recurrsive/core';
import { state, type AnalysisCache } from '../state.js';
import { computeHealthIndex, HEALTH_INDEX_EXPLANATION } from '../health.js';
import { buildReport, labelledStatements, reasoningLines } from '@recurrsive/presentation';
import { CATEGORY_DIMENSION, describeCoverage, describeHealthSize, evidenceGaps, namedRules, type AnalysisCoverage, type ProductionSignals } from '@recurrsive/engine';
import { casesOf, CLOSED_STATUSES, describeOutcomes, outcomeLines, type CasesSize } from '@recurrsive/opportunities';
import { noAnalysisResult } from './result.js';
import type { ConnectionGroup } from '@recurrsive/graph';
import { connectionCounts } from './connections.js';
import { opportunityDetail } from './opportunity-detail.js';
import { defineTool, onThisMachine } from './define.js';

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
    `- **Kind:** ${OPPORTUNITY_KINDS[opp.type].one}`,
    `- **Category:** ${opp.category}`,
    `- **Severity:** ${opp.severity}`,
    `- **Confidence:** ${(opp.confidence * 100).toFixed(0)}%`,
    `- **Status:** ${opp.status}`,
    `- **Effort:** ${opp.effort.t_shirt}`,
    `- **Risk Level:** ${opp.risk.level}`,
    '',
    ...labelledStatements('Problem', opp.problem),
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
): Array<{ dimension: string; score: number | null; issueCount: number; rules: { run: number; total: number }; topRisks: string[] }> {
  return computeHealthIndex(findings, coverage).dimensions.map((d) => {
    const open = opportunities.filter((o) => CATEGORY_DIMENSION[o.category] === d.dimension && !CLOSED_STATUSES.has(o.status));
    const topRisks = open.filter((o) => o.severity === 'critical' || o.severity === 'high').slice(0, 3).map((o) => o.title);
    return { dimension: d.dimension, score: d.score, issueCount: d.findings, rules: d.rules, topRisks };
  });
}

/**
 * What the analysis checked, said wherever a number computed from findings is
 * given. It distinguishes analyzer failures from rules skipped for unavailable
 * evidence and analyzers or rules deliberately left out.
 */
function coverageLines(coverage: AnalysisCoverage): string[] {
  // every rule ran: nothing to add, except what the analysis asked outside the repository
  if (coverage.complete) return (coverage.asked ?? []).length > 0 ? [`**Asked:** ${(coverage.asked ?? []).join(' ')}`, ''] : [];
  const lines: string[] = [];
  if (coverage.failed.length > 0) {
    lines.push('## The analysis is incomplete', '');
    appendAll(lines, coverage.failed.map((f) => `- Analyzer \`${f.id}\` failed: ${f.error}`));
    lines.push(
      '',
      'What these analyzers would have found is unknown: the absence of their findings says nothing, and the numbers below leave them out.',
      '',
    );
  }
  if ((coverage.evidenceSkipped ?? []).length > 0) {
    lines.push('## Some rules could not run', '');
    // each thing that was missing once, with the rules it stopped: forty rules stopped by one reason are one line
    appendAll(lines, evidenceGaps(coverage).map(([reason, rules]) => `- ${namedRules(rules)}: ${reason}`));
    lines.push(
      '',
      'The absence of findings from these rules is not evidence that their issues were fixed.',
      '',
    );
  }
  if ((coverage.evidencePartial ?? []).length > 0) {
    lines.push('## Some rules ran on part of what they read', '');
    appendAll(lines, (coverage.evidencePartial ?? []).map((p) => `- Rule \`${p.ruleId}\` ran, but ${p.reason}`));
    lines.push(
      '',
      'What they found is there; what they did not find was not checked, so their opportunities are left as they were.',
      '',
    );
  }
  lines.push(`**Rules:** ${describeCoverage(coverage)}`, '');
  return lines;
}

/** Cases given of one opportunity, and places with their code across them: what an agent works through before it asks again. */
const CASES_GIVEN: CasesSize = { cases: 20, withCode: 30 };

/** An entity of the graph in a few lines: what it is, where it is, where it came from, and how many connections of each kind it has. */
function entityLines(entity: Entity, connections: readonly ConnectionGroup[]): string[] {
  const loc = entity.source_location;
  return [
    `## ${entity.name}`,
    '',
    `- **Type:** ${entity.type}`,
    `- **Qualified Name:** ${entity.qualified_name}`,
    ...(entity.description ? [`- **Description:** ${entity.description}`] : []),
    ...(loc?.file ? [`- **Location:** \`${placeName({ ...loc, file: loc.file })}\``] : []),
    `- **Source:** ${entity.source}`,
    `- **Tags:** ${entity.tags.join(', ') || 'none'}`,
    ...(connections.length > 0 ? [`- **Connections:** ${connectionCounts(connections)}`] : []),
    `- **ID:** ${entity.id}`,
    '',
  ];
}

/** What the explanation step did. */
function explanationLines(e: NonNullable<AnalysisCache['explanations']>): string[] {
  return ['## Explanations', '', ...reasoningLines(e), 'Read one with get_opportunity_detail.'];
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

/** What an analysis found, in a page: its counts, what the model wrote, the findings by category, the first open opportunities and the health index. */
function analysisSummary(path: string, cache: AnalysisCache): string {
  // The one report's model: open opportunities in rank order, closed ones counted apart
  const input = state.reportInput();
  const report = input ? buildReport(input) : null;
  const closedCount = report ? Object.values(report.opportunities.closed).reduce((a, b) => a + b, 0) : 0;
  const summary = [
    `# Analysis Complete`,
    '',
    `**Project:** ${path}`,
    `**Duration:** ${formatRunTime(cache)}`,
    `**Findings:** ${cache.findings.length}`,
    `**Opportunities:** ${report ? `${report.opportunities.open.length} open${closedCount > 0 ? ` (${closedCount} closed: validated, rejected or archived)` : ''}` : cache.opportunities.length}`,
    `**Analyzed at:** ${cache.analyzedAt}`,
    // What this analysis shows against the one before, and which one that was: the decisions kept in the directory are the directory's
    ...(cache.since ? [
      `**Since ${cache.since.before === 'directory' ? 'the analysis recorded in the project\'s directory (`recurrsive analyze`)' : 'this session\'s analysis before'}:** ${describeOutcomes(cache.since.outcomes)}`,
      // Which opportunity each is about: a count alone does not say what was fixed, what grew or what is new
      ...outcomeLines(cache.since.outcomes, (id) => cache.opportunities.find((o) => o.id === id)?.title).map((line) => `- ${line}`),
    ] : []),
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
  const health = computeHealthIndex(cache.findings, cache.coverage).overall;
  summary.push('', `## Health index: ${health}/100${cache.coverage.complete ? '' : ' (from the rules that ran)'}`, '', `${HEALTH_INDEX_EXPLANATION} ${describeHealthSize(cache.coverage.productLines)}`, '');
  appendAll(summary, coverageLines(cache.coverage));
  return summary.join('\n');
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
  // ── analyze_project ────────────────────────────────────────────────────

  defineTool(
    server,
    'analyze_project',
    onThisMachine('reads', 'reaches out'),
    'Run the Recurrsive analysis pipeline in this MCP process on a project directory of this machine: ' +
    'extracts code facts, builds the knowledge graph, runs the analyzers and ranks the opportunities. ' +
    'The other local tools read this run. Nothing leaves this machine unless include_reasoning sends the open ' +
    'opportunities (their evidence and a few lines of code at their first locations) to an LLM, metrics_url reads the deployment\'s metrics, ' +
    'or lookup_vulnerabilities (or the project\'s own configuration) sends the names and versions in its lockfiles to osv.dev.',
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
      lookup_vulnerabilities: z
        .boolean()
        .optional()
        .describe(
          'Ask an advisory database (osv.dev) which package versions the lockfiles install have known vulnerabilities, and report each ' +
          'with the version that fixes it and whether the product imports the package. It sends those names and versions, and nothing else; ' +
          'names under a scope the project\'s .npmrc keeps on a registry of its own are not sent. Left out, the project\'s own ' +
          'configuration decides (vulnerabilities.lookup), and without it nothing is asked.',
        ),
    },
    async ({ path, analyzers, include_reasoning, metrics_url, lookup_vulnerabilities }) => {
      try {
        // Initialize if needed or if project changed
        if (!state.isInitialized() || state.getProjectPath() !== path) {
          await state.dispose();
          await state.initialize(path);
        }

        const cache = await state.runAnalysis(analyzers, include_reasoning ?? false, metrics_url, lookup_vulnerabilities);

        return {
          content: [{ type: 'text' as const, text: analysisSummary(path, cache) }],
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

  defineTool(
    server,
    'get_opportunities',
    onThisMachine(),
    'Get prioritized improvement opportunities from the most recent analysis. ' +
    'Opportunities are ranked by priority = the severity weights of their locations × confidence ÷ ' +
    'max(1, effort hours), the risk a fix removes per hour; closed ones (validated, rejected, archived) rank last.',
    {
      category: OpportunityCategorySchema.optional().describe('Only opportunities of this category'),
      severity: SeveritySchema.optional().describe('Only opportunities of this severity'),
      top_n: z.number().int().min(1).optional().describe('Maximum number of opportunities to return (default: 10)'),
      status: OpportunityStatusSchema.optional().describe('Only opportunities in this status'),
    },
    async ({ category, severity, top_n, status }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const manager = state.getOpportunities();

        // A value outside a filter's vocabulary never reaches here: the tool's schema refuses it
        const opportunities = manager.list({
          ...(category !== undefined ? { category } : {}),
          ...(severity !== undefined ? { severity } : {}),
          ...(status !== undefined ? { status } : {}),
        });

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
          `# Opportunities (${counted(limited.length)} of ${counted(opportunities.length)} total)`,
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

  defineTool(
    server,
    'get_opportunity_detail',
    onThisMachine(),
    'Get the full detail of a specific opportunity: what is wrong case by case with the code at each place, ' +
    'impact assessment, validation plan, and rollback plan.',
    {
      id: z.string().describe('UUID of the opportunity to retrieve'),
    },
    async ({ id }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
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

        const cache = state.getAnalysisCache();
        const failure = cache?.explanations?.failures?.find((f) => f.opportunity_id === opp.id);
        const cases = casesOf(opp, cache?.findings ?? [], { kept: cache?.code }, CASES_GIVEN);
        const detail = opportunityDetail(opp, state.getOpportunities().list(), cases, failure?.error);

        return {
          content: [{ type: 'text' as const, text: detail }],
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

  defineTool(
    server,
    'query_graph',
    onThisMachine(),
    'Query the Recurrsive knowledge graph: an entity type (file, module, function, class, endpoint, model, ' +
    'dependency, pipeline, infrastructure_resource) lists those entities with how many connections of each kind they have; any other text ' +
    'is searched for in entity names, qualified names and descriptions (as search_graph does), the closest matches first.',
    {
      query: z
        .string()
        .describe(
          'An entity type name (e.g. "function", "endpoint", "model") or text to find in entity names, ' +
          'such as "auth" or "server.ts"',
        ),
      entity_type: EntityTypeSchema.optional().describe('List the entities of this type, whatever the query says'),
      limit: z.number().int().min(1).optional().describe('Maximum results to return (default: 20)'),
    },
    async ({ query, entity_type, limit }) => {
      try {
        if (!state.isInitialized()) {
          return noAnalysisResult();
        }

        const graph = state.getGraph();
        const maxResults = limit ?? 20;

        // Try to interpret query as an entity type
        const entityTypeParse = EntityTypeSchema.safeParse(
          entity_type ?? query.toLowerCase().replace(/\s+/g, '_'),
        );

        // A type lists its entities; anything else is the graph's own search, as `search_graph` and every other surface
        const listed = entityTypeParse.success ? await graph.listEntities({ type: entityTypeParse.data, limit: maxResults }) : null;
        const entities: Entity[] = listed?.data ?? await graph.searchEntities(query, { limit: maxResults });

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
          `**Results:** ${plural(entities.length, 'entity', 'entities')}${
            listed ? `${listed.total > entities.length ? ` of ${counted(listed.total)}` : ''}, what the most depends on first` : entities.length === maxResults ? ' (the closest; more may match)' : ''}`,
          '',
          ...(await Promise.all(entities.map(async (e) => entityLines(e, await graph.connections(e.id, { limit: 0 }))))).flat(),
        ];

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

  defineTool(
    server,
    'get_health_score',
    onThisMachine(),
    'Get the overall health index and each dimension\'s score ' +
    'for the analyzed project. Returns a score from 0–100 with dimension ' +
    'breakdowns and top risks.',
    {},
    async () => {
      try {
        // A number needs an analysis that finished: one that failed after setup left nothing to score
        const cache = state.isInitialized() ? state.getAnalysisCache() : null;
        if (!cache) {
          return noAnalysisResult();
        }

        const opportunities = state.getOpportunities().list();
        const stats = await state.getGraph().getStats();
        const findings = cache.findings;
        const coverage = cache.coverage;
        const health = computeHealthIndex(findings, coverage).overall;
        const maturity = computeMaturityScores(findings, opportunities, coverage);

        const output = [
          `# Health index: ${health}/100${coverage.complete ? '' : ' (from the rules that ran)'}`,
          '',
          `${HEALTH_INDEX_EXPLANATION} ${describeHealthSize(coverage.productLines)}`,
          '',
          ...coverageLines(coverage),
          `**Project:** ${state.getProjectInfo().name}`,
          `**Total Entities:** ${stats.totalEntities}`,
          `**Total Relationships:** ${stats.totalRelationships}`,
          `**Open Opportunities:** ${opportunities.filter((o: Opportunity) => !CLOSED_STATUSES.has(o.status)).length}`,
          `**Open Risks:** ${opportunities.filter((o: Opportunity) => o.type === 'risk' && !CLOSED_STATUSES.has(o.status)).length}`,
          '',
          '## Score by dimension',
          '',
          '| Dimension | Score | Findings | Rules run | Top open risks |',
          '| --- | --- | --- | --- | --- |',
        ];

        for (const dim of maturity) {
          const risks = dim.topRisks.length > 0 ? dim.topRisks.join('; ') : '—';
          // None of its rules ran: not measured, which is not 100
          output.push(dim.score === null
            ? `| ${dim.dimension} | not measured | — | 0 of ${dim.rules.total} | ${risks} |`
            : `| ${dim.dimension} | ${dim.score}/100 | ${dim.issueCount} | ${counted(dim.rules.run)} of ${counted(dim.rules.total)} | ${risks} |`);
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
