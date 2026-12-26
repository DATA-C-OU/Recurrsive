/**
 * Deterministic opportunity builder: findings → opportunities, without an LLM.
 *
 * One opportunity per rule (all of its occurrences), with:
 * - effort from the rule's stated formula (base + hours for each occurrence,
 *   or for each change where one settles several of them),
 * - confidence from the detection precision of the underlying findings,
 * - a validation plan that re-checks the same rule,
 * - impact that is quantified only from collected evidence (see
 *   {@link ImpactEstimator}); otherwise explicitly `not_quantified`, naming the
 *   data that would allow quantification.
 */

import type {
  EffortEstimate,
  Finding,
  FixStep,
  ImpactQuantification,
  Opportunity,
  OpportunityCategory,
  OpportunityType,
  RiskAssessment,
  Severity,
  ValidationPlan,
} from '@recurrsive/core';
import { addUnder, counted, estimated, FixStepSchema, stableId, nowISO, plural, type KnownName } from '@recurrsive/core';
import { SEVERITY_WEIGHT } from './ranking.js';

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

const TYPE_BY_CATEGORY: Partial<Record<OpportunityCategory, OpportunityType>> = {
  security: 'risk', reliability: 'risk', privacy: 'risk', compliance: 'risk', data: 'risk',
  architecture: 'debt', documentation: 'debt', developer_experience: 'debt', infrastructure: 'debt',
  performance: 'opportunity', cost: 'opportunity', ai_quality: 'opportunity', ux: 'opportunity',
  accessibility: 'opportunity', product: 'opportunity',
};

const SKILLS_BY_CATEGORY: Partial<Record<OpportunityCategory, string[]>> = {
  security: ['application security'], reliability: ['backend'], performance: ['backend', 'profiling'],
  architecture: ['software design', 'refactoring'], cost: ['LLM integration'], ai_quality: ['LLM integration', 'evaluation'],
  accessibility: ['frontend', 'accessibility'], ux: ['frontend'], documentation: ['technical writing'],
  developer_experience: ['build & CI'], data: ['database'], infrastructure: ['infrastructure'],
};

/** Supplies an evidence-based impact quantification for a rule, when runtime data allows it. */
export type ImpactEstimator = (ruleId: string, findings: Finding[]) => ImpactQuantification | undefined;

export interface BuildOptions {
  /** Project name; part of each opportunity's stable ID. */
  project: string;
  estimators?: ImpactEstimator[];
  now?: string;
}

interface RuleMeta {
  rule_id: string;
  confidence_basis?: string;
  rule_basis?: string;
  known_as?: KnownName[];
  check_yourself?: string;
  effort?: { baseHours: number; perOccurrenceHours: number };
  quantifiable_with?: string[];
}

function meta(f: Finding): RuleMeta {
  const m = (f.metadata ?? {}) as Partial<RuleMeta>;
  return { rule_id: m.rule_id ?? f.analyzer_id, ...m } as RuleMeta;
}

export function tShirt(hours: number): EffortEstimate['t_shirt'] {
  if (hours <= 2) return 'xs';
  if (hours <= 8) return 's';
  if (hours <= 24) return 'm';
  if (hours <= 80) return 'l';
  return 'xl';
}

/**
 * Risk of making the change (not the severity of the problem): how much
 * code the fix touches. One or two files is low, up to ten medium, more high.
 */
function changeRisk(occurrences: number, files: number): Pick<RiskAssessment, 'level' | 'description'> {
  const level: RiskAssessment['level'] = files === 0 ? 'low' : files <= 2 ? 'low' : files <= 10 ? 'medium' : 'high';
  const where = files === 0 ? 'repository-level files (configuration or documentation)' : `${plural(occurrences, 'location')} in ${plural(files, 'file')}`;
  return { level, description: `The fix touches ${where}; ${level === 'low' ? 'a small, reviewable change' : level === 'medium' ? 'review each file and keep the change behind tests' : 'split the change and land it in steps'}.` };
}

/** How many of its findings an opportunity's problem states one by one (one statement a line); the rest are counted. */
const STATEMENTS_SHOWN = 5;

/** What is wrong where a finding points, in one statement: the first paragraph of its description. */
export function statementOf({ description }: Pick<Finding, 'description'>): string {
  return description.split('\n\n')[0] ?? description;
}

/** The most severe first; those of one severity as the rule made them. */
const bySeverity = (a: Finding, b: Finding): number => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);

/** The findings a rule made, in the order an opportunity states them. */
export function findingsOfRule(findings: readonly Finding[], ruleId: string): Finding[] {
  return findings.filter((f) => meta(f).rule_id === ruleId).sort(bySeverity);
}

/** The problem a group of findings states: one statement a line, a finding each, then how many more there are. */
function problemOf(group: readonly Finding[]): string {
  // One finding more than are stated is stated too: "…and 1 more" would take the line of the statement it hides
  const stated = group.length <= STATEMENTS_SHOWN + 1 ? group : group.slice(0, STATEMENTS_SHOWN);
  return [
    ...stated.map(statementOf),
    ...(group.length > stated.length ? [`…and ${counted(group.length - stated.length)} more.`] : []),
  ].join('\n');
}

function rationaleOf(text: string): string {
  const i = text.indexOf('Why it matters: ');
  return i >= 0 ? text.slice(i + 'Why it matters: '.length) : '';
}

/**
 * How a fix is verified: the next analysis no longer finds it, or, for a
 * finding made from the history, what in the history has to change (the rule
 * says it, finding by finding: no one analysis after the fix shows it); then
 * tests and a review, and the measured metric when the impact was quantified;
 * and what no analysis can see of it, which a person has to do.
 */
function validationPlanOf({ rule_id: ruleId, check_yourself: checkYourself }: RuleMeta, group: readonly Finding[], occurrences: number, quantification: ImpactQuantification): ValidationPlan {
  const fromHistory = group.flatMap((f) => {
    const v = (f.metadata as { verification?: unknown } | undefined)?.verification;
    return typeof v === 'string' ? [v] : [];
  });
  const validation: ValidationPlan = {
    steps: [
      ...(fromHistory.length > 0
        ? fromHistory.slice(0, 10).map((description) => ({ description, type: 'monitoring' as const }))
        : [{ description: `Re-run the analysis; rule ${ruleId} reports 0 occurrences (currently ${occurrences}).`, type: 'automated_test' as const }]),
      { description: 'Add or update tests that cover the changed code paths.', type: 'automated_test' },
      { description: 'Review the change against the rule rationale.', type: 'review' },
    ],
    success_criteria: [`${ruleId}: 0 occurrences`, 'Existing test suite passes'],
    verified_by: fromHistory.length > 0 ? 'history' : 'next_analysis',
    ...(checkYourself ? { check_yourself: checkYourself } : {}),
  };
  if (quantification.status === 'quantified') {
    validation.steps.push({ description: `Compare ${quantification.metric} before and after for at least one full ${quantification.period ?? 'week'}.`, type: 'monitoring', duration: quantification.period ?? '1 week' });
    validation.success_criteria.push(`${quantification.metric} moves within the estimated range (${quantification.low}–${quantification.high} ${quantification.unit})`);
  }
  return validation;
}

/** The changes a finding asks for that others of its rule may ask for too, as its rule stated them. */
export function stepsIn(f: Pick<Finding, 'metadata'>): FixStep[] {
  const its = FixStepSchema.array().safeParse(f.metadata?.['steps']);
  return its.success ? its.data : [];
}

const occurrencesOf = (f: Finding): number => Number((f.metadata as { occurrences?: number } | undefined)?.occurrences) || f.locations.length;

/** How many changes fix these findings: one an occurrence, and one for all the findings that name the same change. */
function changesToMake(group: readonly Finding[]): number {
  const shared = new Set<string>();
  let each = 0;
  for (const f of group) {
    const steps = stepsIn(f);
    for (const { key } of steps) shared.add(key);
    if (steps.length === 0) each += occurrencesOf(f);
  }
  return shared.size + each;
}

/** The hours a rule's author's terms give for its findings, and how they were made. */
function effortOf({ effort: effortModel = { baseHours: 1, perOccurrenceHours: 0.5 } }: RuleMeta, group: readonly Finding[], occurrences: number): { hours: number; made: string } {
  const changes = changesToMake(group);
  // The sum the terms give, and the estimate it is: said at an estimate's precision, once, here
  const summed = effortModel.baseHours + effortModel.perOccurrenceHours * changes;
  const hours = estimated(summed);
  const counted = changes === occurrences ? plural(occurrences, 'occurrence') : `${plural(changes, 'change')} for ${plural(occurrences, 'occurrence')}`;
  return { hours, made: `Effort = ${effortModel.baseHours}h + ${effortModel.perOccurrenceHours}h × ${counted} ${Math.abs(hours - summed) < 1e-9 ? '=' : '≈'} ${hours}h (rule estimate, not measured).` };
}

/** Group findings by rule and turn each group into a fully specified opportunity. */
export function buildOpportunities(findings: Finding[], options: BuildOptions): Opportunity[] {
  const now = options.now ?? nowISO();
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const id = meta(f).rule_id;
    addUnder(groups, id, f);
  }

  const out: Opportunity[] = [];
  for (const [ruleId, group] of groups) {
    group.sort(bySeverity);
    const lead = group[0]!;
    const m = meta(lead);
    const severity = lead.severity;
    // A place is as severe as what lists it unless it says otherwise: under the opportunity, one of a less severe finding says so
    const locations = group.flatMap((f) => (f.severity === severity ? f.locations : f.locations.map((l) => (l.severity ? l : { ...l, severity: f.severity }))));
    // The ranking's cost of delay: each problem at its own severity. A finding counts one problem a place, at the
    // place's severity; one whose places are parts of one problem (a cycle) counts that one, at its own.
    const severityTotal = Math.round(group.reduce((sum, f) => {
      const problems = Number((f.metadata as { problems?: number } | undefined)?.problems) || f.locations.length || 1;
      const each = problems === f.locations.length;
      return sum + (each ? f.locations.reduce((n, l) => n + SEVERITY_WEIGHT[l.severity ?? f.severity], 0) : SEVERITY_WEIGHT[f.severity] * problems);
    }, 0) * 10) / 10;
    const occurrences = group.reduce((n, f) => n + occurrencesOf(f), 0);
    const files = new Set(locations.map((l) => l.file));
    const effort = effortOf(m, group, occurrences);
    // Weighted by occurrences: one high-confidence hit should not be diluted by many weak ones.
    const confidence = Math.round((group.reduce((s, f) => s + f.confidence * f.locations.length, 0) / Math.max(1, locations.length)) * 100) / 100;

    const quantification: ImpactQuantification = options.estimators
      ?.map((e) => e(ruleId, group))
      .find((q): q is ImpactQuantification => q !== undefined)
      ?? { status: 'not_quantified', missing_data: m.quantifiable_with ?? [] };

    const validation = validationPlanOf(m, group, occurrences, quantification);

    const services = [...new Set(locations.map((l) => l.file.split('/').slice(0, 2).join('/')))].slice(0, 20);
    const rationale = rationaleOf(lead.description);
    out.push({
      id: stableId('opportunity', options.project, ruleId),
      title: `${lead.title}${files.size > 1 ? ` (${counted(occurrences)} in ${counted(files.size)} files)` : occurrences > 1 ? ` (${counted(occurrences)})` : ''}`,
      type: TYPE_BY_CATEGORY[lead.category] ?? 'debt',
      category: lead.category,
      severity,
      severity_total: severityTotal,
      problem: problemOf(group),
      evidence: group.flatMap((f) => f.evidence).slice(0, 50),
      recommendation: lead.suggested_fix ?? '',
      expected_impact: {
        summary: rationale || lead.title,
        quantification,
        metrics: quantification.status === 'quantified'
          ? [{ name: quantification.metric, expected_value: `${quantification.low}–${quantification.high} ${quantification.unit}` }]
          : [],
        affected_services: services,
      },
      confidence,
      effort: {
        t_shirt: tShirt(effort.hours),
        estimated_hours: effort.hours,
        skills_required: SKILLS_BY_CATEGORY[lead.category] ?? [],
        dependencies: [],
      },
      risk: {
        ...changeRisk(occurrences, files.size),
        mitigations: ['Fix behind tests; re-run the analysis to confirm the occurrences are gone.'],
        cost_of_inaction: rationale || undefined,
      },
      validation,
      rollback: {
        strategy: 'manual',
        steps: ['Revert the change set that addressed this opportunity.'],
      },
      reasoning: {
        proposer: `rule:${ruleId}`,
        reasoning_trace: m.confidence_basis,
      },
      locations,
      related: [],
      status: 'proposed',
      ...(m.rule_basis ? { rule_basis: m.rule_basis } : {}),
      ...(m.known_as ? { known_as: m.known_as } : {}),
      assumptions: [
        effort.made,
        `Confidence = detection precision of the rule (${m.confidence_basis ?? 'see rule'}), weighted by occurrences.`,
      ],
      tags: [ruleId, lead.category],
      created_at: now,
      updated_at: now,
    });
  }
  return out;
}
