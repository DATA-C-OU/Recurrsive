/**
 * What the latest analysis of a project found on the Recurrsive server, the
 * health it leaves, the rules it asked and what production measures.
 *
 * - `list_findings` — the findings, by severity, kind, rule or where
 * - `get_health` — the health index, each dimension and why
 * - `list_rules` — what the analysis checks, and one rule in full
 * - `get_production` — the metrics read from production: alerts, AI spend
 */

import { z } from 'zod';
import { OpportunityCategorySchema, placeName, ruleOfFinding, SeveritySchema, type Finding } from '@recurrsive/core';
import { HEALTH_DIMENSIONS, placesIn } from '@recurrsive/engine';
import { apiErrorResult, apiGet, apiGetList } from '../api.js';
import type { HealthScore, ServerProduction, ServerRule, ServerRuleInFull } from '../server-types.js';
import { jsonResult } from './result.js';
import { defineTool, narrowed, ofProject, onServer, type Toolbox } from './define.js';

/** Places given of one finding, at most: the rest are counted. */
const PLACES_GIVEN = 5;

/** One finding as a list shows it; asked where, its places there. */
function summary(finding: Finding, path: string | undefined) {
  const there = placesIn(finding, path);
  return {
    id: finding.id,
    title: finding.title,
    says: finding.description,
    rule: ruleOfFinding(finding),
    severity: finding.severity,
    category: finding.category,
    at: there.slice(0, PLACES_GIVEN).map(placeName),
    places: finding.locations.length,
  };
}

/** One rule as a list shows it: enough to choose one and ask for it by id. */
const inShort = ({ id, title, severity, category, languages, enabled, found }: ServerRule) => ({
  id, title, severity, category, languages, enabled,
  found: found.map(({ project, state, places }) => ({ project: project.slug, state, places })),
});

/**
 * Put the tools that read what was found in a box.
 *
 * @param box - Where they are put.
 */
export function registerFindingTools(box: Toolbox): void {
  defineTool(
    box,
    'list_findings',
    ofProject('viewer'),
    'List what the latest analysis of a project on the Recurrsive server found, the most severe first: each finding with its ' +
    'rule, what it says and where. A finding is one rule at one place; the findings of a rule are one opportunity, which is ' +
    'what is decided on. Ask by severity, category, health dimension, rule, or where: `path` takes a file or a directory, to ' +
    'learn what was found there before changing it.',
    {
      severity: SeveritySchema.optional().describe('Only findings of this severity'),
      category: OpportunityCategorySchema.optional().describe('Only findings of this category'),
      dimension: z.enum(HEALTH_DIMENSIONS).optional().describe('Only the findings a health dimension\'s score is computed from'),
      analyzer: z.string().min(1).max(100).optional().describe('Only the findings of this analyzer, by its id (from list_rules)'),
      rule: z.string().min(1).max(100).optional().describe('Only the findings of this rule, by its id (from list_rules, or an opportunity\'s tags)'),
      path: z.string().min(1).max(500).optional().describe('Only findings with a place whose path contains this text: a file ("src/billing/invoice.ts") or a directory ("src/billing")'),
      limit: z.number().int().min(1).max(200).optional().describe('At most this many (default 20)'),
    },
    async ({ limit, ...filter }) => {
      const params = new URLSearchParams({ limit: String(limit ?? 20) });
      for (const [name, value] of Object.entries(filter)) if (value !== undefined) params.set(name, value);
      try {
        const { items, total } = await apiGetList<Finding>(`/api/v1/findings?${params.toString()}`);
        return jsonResult({ findings: items.map((f) => summary(f, filter.path)), total });
      } catch (error) {
        return apiErrorResult(error, 'list the server\'s findings');
      }
    },
    ({ severity, category, dimension, analyzer, rule, path }) => narrowed('Findings', severity, category, dimension, analyzer, rule, path),
  );

  defineTool(
    box,
    'get_health',
    ofProject('viewer'),
    'Get the health of a project on the Recurrsive server as its latest analysis left it: the index from 0 to 100 and the one ' +
    'formula it is computed by, how it changed since the analysis before, each dimension\'s score (null when none of its rules ' +
    'ran) with what takes points off it, and what the analysis checked.',
    {},
    async () => {
      try {
        const { overall, change, formula, dimension_details, coverage, finding_count, opportunity_count, analyzed_at } = await apiGet<HealthScore>('/api/v1/health-score');
        return jsonResult({ index: overall, change, formula, dimensions: dimension_details, coverage, findings: finding_count, open_opportunities: opportunity_count, analyzed_at });
      } catch (error) {
        return apiErrorResult(error, 'get the health');
      }
    },
    () => 'The health index',
  );

  defineTool(
    box,
    'list_rules',
    onServer('viewer'),
    'List the rules the Recurrsive server\'s analyses ask of code: each with what it finds, its severity, the languages it reads, ' +
    'whether it is on, and in which projects it found something. With `rule`, that one in full: how sure it is and from what, ' +
    'why it matters, how it is fixed, its names elsewhere (CWE and the like), and an example in each language it reads, as a diff from ' +
    'what it finds to what it advises.',
    {
      rule: z.string().min(1).max(100).optional().describe('One rule, by its id'),
      category: OpportunityCategorySchema.optional().describe('Only the rules of this category'),
      language: z.string().min(1).max(40).optional().describe('Only the rules that read this language, such as "python"'),
    },
    async ({ rule, category, language }) => {
      try {
        if (rule !== undefined) return jsonResult(await apiGet<ServerRuleInFull>(`/api/v1/rules/${encodeURIComponent(rule)}`));
        const { items } = await apiGetList<ServerRule>('/api/v1/rules');
        const asked = items.filter((r) => (category === undefined || r.category === category) && (language === undefined || r.languages === null || r.languages.includes(language.toLowerCase())));
        return jsonResult({ rules: asked.map(inShort), total: asked.length });
      } catch (error) {
        return apiErrorResult(error, 'list the rules');
      }
    },
    ({ rule, category, language }) => (rule ? `The rule ${rule}` : narrowed('The rules', category, language)),
  );

  defineTool(
    box,
    'get_production',
    ofProject('viewer'),
    'Get what the Recurrsive server last read from a project\'s production metrics: the alerts and which of them fire, the AI ' +
    'spend its service measured over 24 hours, when that was, and why a read failed. `source` is null for a project connected to no metrics.',
    {},
    async () => {
      try {
        const { source, signals } = await apiGet<ServerProduction>('/api/v1/production');
        if (!signals) return jsonResult({ source, read: null });
        const { series, ...read } = signals;
        return jsonResult({ source, read: { ...read, series_read: series.length } });
      } catch (error) {
        return apiErrorResult(error, 'get the production metrics');
      }
    },
    () => 'The production metrics',
  );
}
