/**
 * @module @recurrsive/mcp/tools/opportunity-detail
 *
 * The full detail of one opportunity as `get_opportunity_detail` gives it:
 * one function for each section, each saying only what the opportunity
 * carries. The tool's handler finds the opportunity and joins the sections.
 */

import type { Opportunity } from '@recurrsive/core';
import { CHECK_YOURSELF, effortSaid, evidenceLines, placeName, plural, counted } from '@recurrsive/core';
import { caseLines, debateLine, debateRoundLines, problemStatements, readingLine, stepLines } from '@recurrsive/presentation';
import { priorityFormula, rankingOf, type OpportunityCases } from '@recurrsive/opportunities';

/** A titled list, or nothing when the list is empty. */
const listed = (title: string, items: readonly string[], mark: (item: string, n: number) => string = (item) => `- ${item}`): string[] =>
  (items.length > 0 ? [title, '', ...items.map(mark), ''] : []);

/** What is wrong: case by case with the code of each; as it was stated when the analysis found nothing of it now. */
function problem(opp: Opportunity, cases: OpportunityCases): string[] {
  if (cases.cases.length > 0) return ['## What is wrong, and where', '', ...caseLines(cases)];
  const statements = problemStatements(opp.problem);
  return ['## Problem', '', ...(statements.length > 1 ? statements.map((s) => `- ${s}`) : [opp.problem]), ''];
}

function head(opp: Opportunity, cases: OpportunityCases): string[] {
  return [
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
    ...(cases.steps.length > 0 ? ['## Start here', '', ...stepLines(cases)] : []),
    ...problem(opp, cases),
    '## Recommendation',
    '',
    opp.recommendation,
    '',
  ];
}

function evidence(opp: Opportunity): string[] {
  return ['## Evidence', '', ...opp.evidence.flatMap((ev) => [
    `### ${ev.type} evidence (confidence: ${(ev.confidence * 100).toFixed(0)}%)`,
    '',
    ...evidenceLines(ev),
    '',
    `- **Source:** ${ev.source}`,
    `- **Collected:** ${ev.collected_at}`,
    `- **Related entities:** ${ev.entity_ids.join(', ') || 'none'}`,
    '',
  ])];
}

function impact(opp: Opportunity): string[] {
  const { summary, metrics, affected_services: services, business_value: value } = opp.expected_impact;
  const metric = (m: (typeof metrics)[number]): string => [
    `- **${m.name}**`,
    ...(m.current_value !== undefined ? [`current: ${String(m.current_value)}`] : []),
    ...(m.expected_value !== undefined ? [`expected: ${String(m.expected_value)}`] : []),
    ...(m.change_percent !== undefined ? [`change: ${m.change_percent}%`] : []),
  ].join(', ');
  return [
    '## Expected Impact',
    '',
    `**Summary:** ${summary}`,
    '',
    ...(metrics.length > 0 ? ['**Metrics:**', '', ...metrics.map(metric), ''] : []),
    ...(services.length > 0 ? [`**Affected Services:** ${services.join(', ')}`, ''] : []),
    ...(value ? [`**Business Value:** ${value}`, ''] : []),
  ];
}

function effort({ effort: e }: Opportunity): string[] {
  return [
    '## Effort Estimate',
    '',
    `- **Estimate:** ${effortSaid(e)} (the rule's estimate, not measured)`,
    ...(e.estimated_days !== undefined ? [`- **Estimated days:** ${e.estimated_days}`] : []),
    ...(e.skills_required.length > 0 ? [`- **Skills required:** ${e.skills_required.join(', ')}`] : []),
    ...(e.dependencies.length > 0 ? [`- **Dependencies:** ${e.dependencies.join(', ')}`] : []),
    '',
  ];
}

function risk({ risk: r }: Opportunity): string[] {
  return ['## Risk Assessment', '', `- **Level:** ${r.level}`, `- **Description:** ${r.description}`, '', ...listed('**Mitigations:**', r.mitigations)];
}

function validation({ validation: v }: Opportunity): string[] {
  return [
    '## Validation Plan',
    '',
    ...v.steps.map((step) => `- [${step.type}] ${step.description}${step.duration ? ` (${step.duration})` : ''}`),
    '',
    ...listed('**Success Criteria:**', v.success_criteria),
    ...(v.check_yourself ? [`**${CHECK_YOURSELF}:** ${v.check_yourself}`, ''] : []),
  ];
}

function rollback({ rollback: r }: Opportunity): string[] {
  return [
    '## Rollback Plan',
    '',
    `- **Strategy:** ${r.strategy}`,
    ...(r.estimated_duration ? [`- **Estimated duration:** ${r.estimated_duration}`] : []),
    ...(r.data_impact ? [`- **Data impact:** ${r.data_impact}`] : []),
    '',
    ...listed('**Steps:**', r.steps, (step) => `1. ${step}`),
  ];
}

function locations(opp: Opportunity): string[] {
  return [
    ...listed('## Source Locations', opp.locations.map((loc) => `\`${placeName(loc)}\``)),
    ...(opp.related.length > 0 ? ['## Related Opportunities', '', `IDs: ${opp.related.join(', ')}`, ''] : []),
  ];
}

/** How it was found: one deterministic rule; the model only explains. */
function found(opp: Opportunity): string[] {
  return [
    '## How it was found',
    '',
    `- **Rule:** ${opp.tags?.[0] ?? opp.reasoning.proposer.replace(/^rule:/, '')}`,
    ...(opp.known_as ? [`- **Also called:** ${opp.known_as.map((k) => (k.address ? `[${k.name}](${k.address})` : k.name)).join(', ')}`] : []),
    ...(opp.reasoning.reasoning_trace ? [`- **Detection basis:** ${opp.reasoning.reasoning_trace}`] : []),
    '',
  ];
}

/** Where it ranks: the rule engine's formula with this opportunity's numbers. */
function priority(opp: Opportunity, all: readonly Opportunity[]): string[] {
  const r = rankingOf([...all]).get(opp.id);
  if (!r) return [];
  return [
    '## Priority',
    '',
    r.rank !== null
      ? `Rank ${r.rank} of ${r.of} open: ${priorityFormula(r)}.`
      : 'Not ranked: decided opportunities need no more work, so they rank below every open one.',
    '',
  ];
}

/** What the model wrote of it, or that it failed to. */
function explanation(opp: Opportunity, failure: string | undefined): string[] {
  const e = opp.explanation;
  if (!e) return failure ? ['## Explanation', '', `Not written: the model's explanation failed (${failure}). Analyzing again with include_reasoning tries again.`, ''] : [];
  const readings = e.findings.flatMap((f) => {
    const debate = debateLine(f);
    return [`- ${readingLine(f)}${debate ? ` _${debate}_` : ''}`, ...(f.debate ? debateRoundLines(f.debate).map((l) => `  ${l}`) : [])];
  });
  return [
    '## Explanation',
    '',
    `_Written by a language model (${e.model}) on ${e.generated_at} from the evidence above; it changes no score, rank, effort or impact._`,
    '',
    e.summary,
    '',
    ...(readings.length > 0 ? [`**Findings checked** (${counted(e.findings.length)} of ${plural(opp.locations.length, 'location')}, those whose code the model read):`, '', ...readings, ''] : []),
    `**Priority here:** ${e.priority}`,
    '',
    `**Effort here:** ${e.effort}`,
    '',
    '**Fix plan:**',
    '',
    ...e.steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    ...listed('**Caveats:**', e.caveats),
  ];
}

/**
 * Everything said of one opportunity, in Markdown.
 *
 * @param opp - The opportunity.
 * @param all - Every opportunity of the analysis, for its rank among them.
 * @param cases - What the analysis found of it, with the code.
 * @param failure - Why the model's explanation of it failed, when it did.
 */
export function opportunityDetail(opp: Opportunity, all: readonly Opportunity[], cases: OpportunityCases, failure: string | undefined): string {
  return [
    // A case says what it rests on beside its code
    ...head(opp, cases), ...(cases.cases.length > 0 ? [] : evidence(opp)), ...impact(opp), ...effort(opp), ...risk(opp), ...validation(opp), ...rollback(opp),
    ...locations(opp), ...found(opp), ...priority(opp, all), ...explanation(opp, failure),
  ].join('\n');
}
