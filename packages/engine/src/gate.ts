/**
 * The gate: whether a project may be said to pass, as it stands.
 *
 * One answer on every surface (the CLI's exit code, the API, MCP, the
 * project's Overview). It reads the project's open opportunities: one at or
 * above a severity fails it, one at or above a lower severity warns. So a
 * recorded decision (rejected, with its reason) or a verified fix clears it,
 * and nothing else does. Two more things fail it, and each is said apart: an
 * analysis that did not finish (an analyzer that failed found nothing because
 * it did not run to the end, so its silence cannot pass anything), and rules
 * of the project's own that could not be read (the defaults would then pass
 * what the project meant to stop).
 */

import {
  DEFAULT_GATE_RULES, SeveritySchema, parsedLanguageNames, plural,
  type GateHit, type GateRuleSource, type GateRules, type GateRulesInForce, type GateThreshold, type GateVerdict, type Opportunity, type Severity,
} from '@recurrsive/core';
import { allRules, unknownKinds, unknownRules, unreadByLanguage } from '@recurrsive/analyzers';
import { isClosed, ruleOf } from '@recurrsive/opportunities';
import { evidenceGaps, namedRules, partialGaps, they, unreadCode, type AnalysisCoverage } from './coverage.js';

/** Most severe first: the order core's schema gives the words. */
const SEVERITY_ORDER: readonly Severity[] = SeveritySchema.options;

/** The rules of a project that states none. */
export const DEFAULT_GATE: GateRulesInForce = { rules: DEFAULT_GATE_RULES, source: 'default' };

/** Whether `severity` is at or above `threshold`; nothing reaches `none`. */
export function reaches(severity: Severity, threshold: GateThreshold): threshold is Severity {
  return threshold !== 'none' && SEVERITY_ORDER.indexOf(severity) <= SEVERITY_ORDER.indexOf(threshold);
}

interface Stated { threshold: GateThreshold; stated_by: GateRuleSource }

/** One threshold for what a rule of a category found: the most specific statement of it wins (its rule's, then its category's, then the project's). */
function stated(rules: GateRules, subject: { rule: string; category: Opportunity['category'] }, level: 'fail_on' | 'warn_on'): Stated {
  const ofRule = rules.rules[subject.rule]?.[level];
  if (ofRule !== undefined) return { threshold: ofRule, stated_by: 'rule' };
  const ofCategory = rules.categories[subject.category]?.[level];
  if (ofCategory !== undefined) return { threshold: ofCategory, stated_by: 'category' };
  return { threshold: rules[level], stated_by: 'project' };
}

/**
 * What the rules in force say of something a rule found at a severity: it
 * fails the gate, it warns, or neither. One judgment for the gate over a
 * project's open opportunities and for a change's introduced findings.
 */
export function gateLevelOf(rules: GateRules, subject: { rule: string; category: Opportunity['category']; severity: Severity }): { level: 'fail' | 'warn'; threshold: Severity; stated_by: GateRuleSource } | null {
  const fail = stated(rules, subject, 'fail_on');
  if (reaches(subject.severity, fail.threshold)) return { level: 'fail', threshold: fail.threshold, stated_by: fail.stated_by };
  const warn = stated(rules, subject, 'warn_on');
  if (reaches(subject.severity, warn.threshold)) return { level: 'warn', threshold: warn.threshold, stated_by: warn.stated_by };
  return null;
}

function hit(opportunity: Opportunity, threshold: Severity, statedBy: GateRuleSource): GateHit {
  return {
    id: opportunity.id, title: opportunity.title, severity: opportunity.severity, category: opportunity.category,
    rule: ruleOf(opportunity) || null, threshold, stated_by: statedBy,
  };
}

/** "at or above "high"" when every hit was judged by one threshold; nothing when they differ (each hit says its own). */
function sharedThreshold(hits: readonly GateHit[]): string {
  const thresholds = new Set(hits.map((h) => h.threshold));
  return thresholds.size === 1 ? ` (at or above "${hits[0]!.threshold}")` : '';
}

export interface GateInput {
  /** The project's opportunities as they stand, in rank order: decisions applied, closed ones included or not. */
  opportunities: readonly Opportunity[];
  /** What the analysis they come from checked. */
  coverage: AnalysisCoverage;
  /** The rules in force; the defaults when left out. */
  inForce?: GateRulesInForce;
}

/**
 * Why a project cannot be said to pass, whatever its opportunities are: what
 * the analysis could not finish or read, and rules that could not be read.
 * No decision and no fix of an opportunity clears one of these.
 */
export function notJudged(input: GateInput): string[] {
  const inForce = input.inForce ?? DEFAULT_GATE;
  const reasons: string[] = [];
  // Evidence that was never there (a shallow checkout has no full git history) is said in
  // coverage and leaves the rules that read it unrun, without failing the gate. What the
  // analysis set out to do and could not finish is different: an analyzer that failed, or
  // evidence that was asked for and did not arrive (a lookup the network cut short).
  const evidenceSkipped = input.coverage.evidenceSkipped ?? [];
  const unfinished = [
    ...input.coverage.failed.map((f) => `${f.id}: ${f.error}`),
    ...evidenceGaps({ evidenceSkipped: evidenceSkipped.filter((skip) => skip.state === 'failed') }).map(([reason]) => reason),
  ];
  if (unfinished.length > 0) {
    reasons.push(`The analysis is incomplete (${unfinished.join('; ')}), so it cannot be said to pass.`);
  }
  // Source that is there and of which nothing was read: the gate judged none of the project's code
  const code = input.coverage.code;
  if (code && code.files > 0 && code.read === 0) {
    reasons.push(`None of the project's ${plural(code.files, 'source file')} was read (${unreadByLanguage(code.unread)}; Recurrsive reads ${parsedLanguageNames()}), so it cannot be said to pass.`);
  }
  // No code it knows, and files nobody lists: they may be all the project's code, in a language younger than any table
  const kinds = unknownKinds(code);
  if (kinds) {
    reasons.push(`No code Recurrsive knows was found, and ${kinds}: nothing was judged, so it cannot be said to pass.`);
  }
  if (inForce.problem) {
    reasons.push(`The project's gate rules could not be read (${inForce.problem}), so it cannot be said to pass.`);
  }
  return reasons;
}

/** The gate's answer for a project as it stands. */
export function evaluateGate(input: GateInput): GateVerdict {
  const inForce = input.inForce ?? DEFAULT_GATE;
  const open = input.opportunities.filter((o) => !isClosed(o));
  const failing: GateHit[] = [];
  const warnings: GateHit[] = [];
  for (const opportunity of open) {
    const judged = gateLevelOf(inForce.rules, { rule: ruleOf(opportunity), category: opportunity.category, severity: opportunity.severity });
    if (judged) (judged.level === 'fail' ? failing : warnings).push(hit(opportunity, judged.threshold, judged.stated_by));
  }

  const reasons = [
    ...(failing.length > 0 ? [`${plural(failing.length, 'open opportunity fails', 'open opportunities fail')} the gate${sharedThreshold(failing)}.`] : []),
    ...notJudged(input),
  ];

  // A rule the project names and the analysis does not have (misspelled, or removed since) gates nothing: said, so it is not relied on
  const known = new Set(allRules().map((r) => r.id));
  const unknown = Object.keys(inForce.rules.rules).filter((id) => !known.has(id)).sort();
  const notes = unknown.length > 0
    ? [`The gate's rules name ${unknownRules(unknown, '"')}, which ${unknown.length === 1 ? 'is no rule' : 'are no rules'} of this analysis: ${unknown.length === 1 ? 'it gates' : 'they gate'} nothing.`]
    : [];
  const unavailable = [...new Set((input.coverage.evidenceSkipped ?? []).filter((skip) => skip.state !== 'failed').map((skip) => skip.ruleId))];
  if (unavailable.length > 0) {
    notes.push(`The gate did not assess ${namedRules(unavailable)} because required evidence was unavailable; see analysis coverage.`);
  }
  const unread = unreadCode(input.coverage);
  if (unread) notes.push(`${unread}: the gate says nothing about them.`);
  // Ran on less than they read: what they found counts, what they did not find was not checked
  for (const [reason, rules] of partialGaps(input.coverage)) {
    notes.push(`The gate assessed ${rules.join(', ')}, but ${reason}: an opportunity ${they(rules)} did not find was not checked; see analysis coverage.`);
  }

  return { verdict: reasons.length === 0 ? 'pass' : 'fail', failing, warnings, reasons, notes, open: open.length, in_force: inForce };
}

/** The verdict in one sentence, as every surface says it. */
export function describeGateVerdict(verdict: GateVerdict): string {
  if (verdict.verdict === 'fail') return `The gate fails: ${verdict.reasons.join(' ')}`;
  return verdict.warnings.length > 0 ? `The gate passes, with ${plural(verdict.warnings.length, 'warning')}.` : 'The gate passes.';
}

/** The rules in force with this run's `--fail-on` over the project's threshold; a category's or a rule's own statement stands. */
export function withFailOn(inForce: GateRulesInForce, threshold: Severity): GateRulesInForce {
  return { ...inForce, rules: { ...inForce.rules, fail_on: threshold }, source: 'run' };
}

/** One sentence for what the rules in force do, as every surface says it. */
export function describeGateRules(inForce: GateRulesInForce): string {
  const { rules } = inForce;
  const level = (t: GateThreshold): string => (t === 'none' ? 'nothing' : `"${t}" or above`);
  const own = [...Object.keys(rules.categories), ...Object.keys(rules.rules)];
  const from = inForce.source === 'default' ? 'the default rules'
    : inForce.source === 'repository' ? `the rules in ${inForce.file ?? 'the repository'}`
      : `this run's threshold${inForce.file ? ` over ${inForce.file}` : ''}`;
  return `Fails on an open opportunity at ${level(rules.fail_on)}, warns at ${level(rules.warn_on)}`
    + `${own.length > 0 ? `; ${own.join(', ')} ${own.length === 1 ? 'has its' : 'have their'} own thresholds` : ''} (${from}).`;
}
