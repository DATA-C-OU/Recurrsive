/**
 * The gate: whether a project may be said to pass, as it stands.
 *
 * One answer on every surface (the CLI's exit code, the API, MCP, the
 * project's Overview). It reads the project's open opportunities and asks
 * two things of each. Whether the code added to what was there when it was
 * first found: what it added fails the gate at one severity (`fail_on_added`,
 * "high" unless the project says otherwise). And how severe it is, whenever
 * it came: at another (`fail_on`, "critical") it fails as it stands. So a
 * codebase that was there before anybody looked is not failed for all it
 * holds, and is held to holding no more of it: the judgment a change gets
 * (`change.ts`), asked of the whole project. A recorded decision (rejected,
 * with its reason) or a verified fix clears an opportunity, and nothing else
 * does. Two more things fail the gate, and each is said apart: an analysis
 * that did not finish (an analyzer that failed found nothing because it did
 * not run to the end, so its silence cannot pass anything), and rules of the
 * project's own that could not be read (the defaults would then pass what
 * the project meant to stop).
 */

import {
  PRODUCT,
  DEFAULT_GATE_RULES, SeveritySchema, parsedLanguageNames, plural,
  type GateHit, type GateLevels, type GateRuleSource, type GateRules, type GateRulesInForce, type GateThreshold, type GateVerdict, type Opportunity, type Severity,
} from '#core';
import { allRules, unknownKinds, unknownRules, unreadByLanguage } from '#analyzers';
import { addedTo, isClosed, ruleOf, type Added } from '#opportunities';
import { evidenceGaps, namedRules, partialGaps, they, unreadCode, type AnalysisCoverage } from './coverage.js';

/** Most severe first: the order core's schema gives the words. */
const SEVERITY_ORDER: readonly Severity[] = SeveritySchema.options;

/** The rules of a project that states none. */
export const DEFAULT_GATE: GateRulesInForce = { rules: DEFAULT_GATE_RULES, source: 'default' };

/**
 * The rules kept with an analysis, as they are in force now. One kept before
 * what the code added had its own threshold says none for it: where the
 * project stated no rules, the defaults are those of the code that judges
 * now; where it stated its own, its one threshold spoke for everything.
 */
function inForceNow(kept: GateRulesInForce | undefined): GateRulesInForce {
  if (!kept || (kept.source === 'default' && !kept.problem)) return DEFAULT_GATE;
  const stated: Partial<GateRules> = kept.rules;
  return stated.fail_on_added === undefined ? { ...kept, rules: { ...kept.rules, fail_on_added: kept.rules.fail_on } } : kept;
}

/** Whether `severity` is at or above `threshold`; nothing reaches `none`. */
export function reaches(severity: Severity, threshold: GateThreshold): threshold is Severity {
  return threshold !== 'none' && SEVERITY_ORDER.indexOf(severity) <= SEVERITY_ORDER.indexOf(threshold);
}

interface Stated { threshold: GateThreshold; stated_by: GateRuleSource }

type Level = 'fail_on' | 'fail_on_added' | 'warn_on';

/** One threshold for what a rule of a category found: the most specific statement of it wins (its rule's, then its category's, then the project's). */
function stated(rules: GateRules, subject: { rule: string; category: Opportunity['category'] }, level: Level): Stated {
  // A rule's or a category's `fail_on` alone speaks for what the code added too
  const of = (levels: GateLevels | undefined): GateThreshold | undefined => (level === 'fail_on_added' ? levels?.fail_on_added ?? levels?.fail_on : levels?.[level]);
  const ofRule = of(rules.rules[subject.rule]);
  if (ofRule !== undefined) return { threshold: ofRule, stated_by: 'rule' };
  const ofCategory = of(rules.categories[subject.category]);
  if (ofCategory !== undefined) return { threshold: ofCategory, stated_by: 'category' };
  return { threshold: rules[level], stated_by: 'project' };
}

/**
 * What the rules in force say of something a rule found at a severity: it
 * fails the gate, it warns, or neither. One judgment for the gate over a
 * project's open opportunities and for a change's introduced findings. What
 * the code `added` fails at its own threshold; what reaches the threshold of
 * anything open fails either way.
 */
export function gateLevelOf(
  rules: GateRules,
  subject: { rule: string; category: Opportunity['category']; severity: Severity },
  what: GateHit['because'] = 'open',
): { level: 'fail' | 'warn'; threshold: Severity; stated_by: GateRuleSource } | null {
  for (const level of what === 'added' ? (['fail_on_added', 'fail_on'] as const) : (['fail_on'] as const)) {
    const fail = stated(rules, subject, level);
    if (reaches(subject.severity, fail.threshold)) return { level: 'fail', threshold: fail.threshold, stated_by: fail.stated_by };
  }
  const warn = stated(rules, subject, 'warn_on');
  if (reaches(subject.severity, warn.threshold)) return { level: 'warn', threshold: warn.threshold, stated_by: warn.stated_by };
  return null;
}

function hit(opportunity: Opportunity, threshold: Severity, statedBy: GateRuleSource, added?: Added): GateHit {
  return {
    id: opportunity.id, title: opportunity.title, severity: opportunity.severity, category: opportunity.category,
    rule: ruleOf(opportunity) || null, threshold, stated_by: statedBy,
    ...(added ? { because: 'added', places: { now: added.now, were: added.were, in: added.in } } : { because: 'open' }),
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
  const inForce = inForceNow(input.inForce);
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
    reasons.push(`None of the project's ${plural(code.files, 'source file')} was read (${unreadByLanguage(code.unread)}; ${PRODUCT.name} reads ${parsedLanguageNames()}), so it cannot be said to pass.`);
  }
  // No code it knows, and files nobody lists: they may be all the project's code, in a language younger than any table
  const kinds = unknownKinds(code);
  if (kinds) {
    reasons.push(`No code ${PRODUCT.name} knows was found, and ${kinds}: nothing was judged, so it cannot be said to pass.`);
  }
  if (inForce.problem) {
    reasons.push(`The project's gate rules could not be read (${inForce.problem}), so it cannot be said to pass.`);
  }
  return reasons;
}

/** Where the gate puts an open opportunity, with what judged it; nothing for one below every threshold. */
function judged(opportunity: Opportunity, rules: GateRules): { as: 'failing' | 'held' | 'warnings'; hit: GateHit } | null {
  const subject = { rule: ruleOf(opportunity), category: opportunity.category };
  const whole = { ...subject, severity: opportunity.severity };
  // As it stands, whenever it came
  const asItStands = gateLevelOf(rules, whole);
  if (asItStands?.level === 'fail') return { as: 'failing', hit: hit(opportunity, asItStands.threshold, asItStands.stated_by) };
  // By what the code added to what was there, judged at the severity of the places added
  const added = addedTo(opportunity);
  const byAdded = added ? gateLevelOf(rules, { ...subject, severity: added.severity }, 'added') : null;
  if (added && byAdded?.level === 'fail') return { as: 'failing', hit: hit(opportunity, byAdded.threshold, byAdded.stated_by, added) };
  // It would fail had the code added it, and all it has was there: held where it is
  const ifAdded = gateLevelOf(rules, whole, 'added');
  if (ifAdded?.level === 'fail') return { as: 'held', hit: hit(opportunity, ifAdded.threshold, ifAdded.stated_by) };
  return asItStands ? { as: 'warnings', hit: hit(opportunity, asItStands.threshold, asItStands.stated_by) } : null;
}

/** What the gate did not judge, each in a sentence: so that a pass is not relied on for it. */
function notJudgedNotes(input: GateInput, inForce: GateRulesInForce): string[] {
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
  return notes;
}

/** The gate's answer for a project as it stands. */
export function evaluateGate(input: GateInput): GateVerdict {
  const inForce = inForceNow(input.inForce);
  const open = input.opportunities.filter((o) => !isClosed(o));
  const lists: Record<'failing' | 'held' | 'warnings', GateHit[]> = { failing: [], held: [], warnings: [] };
  for (const opportunity of open) {
    const one = judged(opportunity, inForce.rules);
    if (one) lists[one.as].push(one.hit);
  }
  const { failing } = lists;
  const [asTheyStand, byWhatWasAdded] = [failing.filter((h) => h.because === 'open'), failing.filter((h) => h.because === 'added')];
  const reasons = [
    ...(asTheyStand.length > 0 ? [`${plural(asTheyStand.length, 'open opportunity fails', 'open opportunities fail')} the gate${sharedThreshold(asTheyStand)}.`] : []),
    ...(byWhatWasAdded.length > 0 ? [`The code added to ${plural(byWhatWasAdded.length, 'open opportunity', 'open opportunities')} since ${byWhatWasAdded.length === 1 ? 'it was' : 'they were'} first found${sharedThreshold(byWhatWasAdded)}.`] : []),
    ...notJudged(input),
  ];
  return { verdict: reasons.length === 0 ? 'pass' : 'fail', ...lists, reasons, notes: notJudgedNotes(input, inForce), open: open.length, in_force: inForce };
}

/** The verdict in one sentence, as every surface says it. */
export function describeGateVerdict(verdict: GateVerdict): string {
  if (verdict.verdict === 'fail') return `The gate fails: ${verdict.reasons.join(' ')}`;
  const held = verdict.held.length;
  const warn = verdict.warnings.length;
  if (held === 0) return warn > 0 ? `The gate passes, with ${plural(warn, 'warning')}.` : 'The gate passes.';
  // What passes because it was there is said: a pass is not a project with nothing to do
  const were = `${plural(held, 'open opportunity', 'open opportunities')}${sharedThreshold(verdict.held)} ${held === 1 ? 'was' : 'were'} there when first found, and the code has ${held === 1 ? 'not added to it' : 'added to none'}`;
  return `The gate passes: ${were}.${warn > 0 ? ` ${plural(warn, 'warning')}.` : ''}`;
}

/** The rules in force with this run's `--fail-on`: anything open at that severity fails, whenever it came. A category's or a rule's own statement stands. */
export function withFailOn(inForce: GateRulesInForce, threshold: Severity): GateRulesInForce {
  return { ...inForce, rules: { ...inForce.rules, fail_on: threshold, fail_on_added: threshold }, source: 'run' };
}

/** One sentence for what the rules in force do, as every surface says it. */
export function describeGateRules(inForce: GateRulesInForce): string {
  const { rules } = inForce;
  const level = (t: GateThreshold): string => (t === 'none' ? 'nothing' : `"${t}" or above`);
  const own = [...Object.keys(rules.categories), ...Object.keys(rules.rules)];
  const from = inForce.source === 'default' ? 'the default rules'
    : inForce.source === 'repository' ? `the rules in ${inForce.file ?? 'the repository'}`
      : `this run's threshold${inForce.file ? ` over ${inForce.file}` : ''}`;
  // Where anything open fails at the severity of what is added, or below it, one threshold says both
  const addedApart = rules.fail_on_added !== 'none' && !(rules.fail_on !== 'none' && reaches(rules.fail_on_added, rules.fail_on));
  const fails = addedApart
    ? `Fails on what the code added to an open opportunity at ${level(rules.fail_on_added)}${rules.fail_on === 'none' ? '' : `, and on any open opportunity at ${level(rules.fail_on)}`}`
    : `Fails on an open opportunity at ${level(rules.fail_on)}`;
  return `${fails}; warns at ${level(rules.warn_on)}`
    + `${own.length > 0 ? `; ${own.join(', ')} ${own.length === 1 ? 'has its' : 'have their'} own thresholds` : ''} (${from}).`;
}
