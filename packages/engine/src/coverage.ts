/**
 * What an analysis checked. Every surface that shows a number computed from
 * findings (the health index, a dimension's score, a gate's verdict) reads
 * this to say what the number was computed from: a rule that did not run
 * found nothing, which is not the same as nothing being there.
 *
 * Four reasons a rule did not run, kept apart because they mean different
 * things:
 * - its analyzer **failed**;
 * - its analyzer was **left out** on purpose (a selection, a setting);
 * - the rule itself is **turned off**;
 * - evidence the rule **needs** was unavailable, so its silence cannot be
 *   treated as a clean result.
 *
 * A rule can also run on evidence that shows what is there but not what is
 * not (a git history shorter than its window, whose counts are lower bounds):
 * it ran, what it found stands, and what it did not find was **not checked**
 * (`evidencePartial`). Its opportunities are never closed by its silence.
 *
 * A fifth case is not one of them: a rule that reads evidence gathered only
 * when an analysis asks for it (the lookup of known vulnerabilities, which
 * sends what a project installs to a third party) is **no part** of an
 * analysis that did not ask. It is not counted among that analysis's rules,
 * so "all rules ran" stays true of it.
 */

import { ANALYZER_DEFINITIONS, isOptIn, standingRules } from '@recurrsive/analyzers';
import type { EvidenceState, MaturityDimension } from '@recurrsive/core';
import { CATEGORY_DIMENSION, HEALTH_DIMENSIONS } from './health.js';

export interface EvidenceCoverageSkip {
  ruleId: string;
  needId: string;
  state: Exclude<EvidenceState, 'available' | 'not_applicable'>;
  reason: string;
}

/** A rule that ran on evidence that can show what is there, not what is not. */
export interface EvidencePartial {
  ruleId: string;
  needId: string;
  reason: string;
}

export interface AnalysisCoverage {
  /** Rules that ran, of the rules this analysis had: every rule, less those reading evidence it did not ask for. */
  rules: { run: number; total: number };
  /** Analyzers that could not finish, with why. */
  failed: Array<{ id: string; error: string }>;
  /** Analyzers left out on purpose. */
  notRun: string[];
  /** Rules turned off, in analyzers that ran. */
  disabledRules: string[];
  /** Rules skipped because declared required evidence was not available. */
  evidenceSkipped: EvidenceCoverageSkip[];
  /** Rules that ran on evidence that shows what is there but not what is not: what they did not find was not checked. Absent in coverage recorded before it was. */
  evidencePartial?: EvidencePartial[];
  /**
   * What the analysis asked outside the repository, each in a sentence (the
   * lookup of known vulnerabilities: which database, about how many package
   * versions). Absent when it asked nothing.
   */
  asked?: string[];
  /** For each health dimension: its rules that ran, of its rules. */
  dimensions: Record<MaturityDimension, { run: number; total: number }>;
  /** Every rule ran. */
  complete: boolean;
}

/** The dimension each rule reports to. */
const RULE_DIMENSION: ReadonlyMap<string, MaturityDimension> = new Map(
  ANALYZER_DEFINITIONS.flatMap((a) => a.rules.flatMap((r) => {
    const dimension = CATEGORY_DIMENSION[r.category];
    return dimension ? [[r.id, dimension] as const] : [];
  })),
);

/** Coverage of a run, including rules skipped because their declared evidence was unavailable. */
export function coverageOf(run: {
  analyzers: { run: readonly string[]; failed: ReadonlyArray<{ id: string; error: string }> };
  rulesRun: readonly string[];
  evidenceSkipped?: readonly EvidenceCoverageSkip[];
  /**
   * Rules that were no part of this run, reading evidence it did not ask for.
   * Left out, they are the opt-in rules that neither ran nor lacked evidence.
   */
  notAskedFor?: readonly string[];
  asked?: readonly string[];
  evidencePartial?: readonly EvidencePartial[];
}): AnalysisCoverage {
  const ran = new Set(run.analyzers.run);
  const failed = new Set(run.analyzers.failed.map((f) => f.id));
  const rulesRun = new Set(run.rulesRun);
  const evidenceSkipped = [...(run.evidenceSkipped ?? [])];
  const skippedRuleIds = new Set(evidenceSkipped.map((skip) => skip.ruleId));
  const dimensions = Object.fromEntries(HEALTH_DIMENSIONS.map((d) => [d, { run: 0, total: 0 }])) as Record<MaturityDimension, { run: number; total: number }>;
  let total = 0;
  let count = 0;
  const disabledRules: string[] = [];
  const notAskedFor = run.notAskedFor ? new Set(run.notAskedFor) : undefined;
  const outside = (rule: (typeof ANALYZER_DEFINITIONS)[number]['rules'][number]): boolean => notAskedFor
    ? notAskedFor.has(rule.id)
    : isOptIn(rule) && !rulesRun.has(rule.id) && !skippedRuleIds.has(rule.id);
  for (const analyzer of ANALYZER_DEFINITIONS) {
    for (const rule of analyzer.rules) {
      if (outside(rule)) continue;
      total++;
      const dimension = RULE_DIMENSION.get(rule.id);
      if (dimension) dimensions[dimension].total++;
      if (rulesRun.has(rule.id)) {
        count++;
        if (dimension) dimensions[dimension].run++;
      } else if (ran.has(analyzer.id) && !skippedRuleIds.has(rule.id)) {
        disabledRules.push(rule.id);
      }
    }
  }
  return {
    rules: { run: count, total },
    failed: run.analyzers.failed.map((f) => ({ id: f.id, error: f.error })),
    notRun: ANALYZER_DEFINITIONS.map((a) => a.id).filter((id) => !ran.has(id) && !failed.has(id)),
    disabledRules: disabledRules.sort(),
    evidenceSkipped: evidenceSkipped.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.needId.localeCompare(b.needId)),
    evidencePartial: [...(run.evidencePartial ?? [])].sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.needId.localeCompare(b.needId)),
    ...(run.asked && run.asked.length > 0 ? { asked: [...run.asked] } : {}),
    dimensions,
    complete: count === total,
  };
}

/** Coverage of an analysis in which every rule ran: every rule of an analysis that asked for nothing more than the repository. */
export function fullCoverage(): AnalysisCoverage {
  return coverageOf({
    analyzers: { run: ANALYZER_DEFINITIONS.map((a) => a.id), failed: [] },
    rulesRun: standingRules().map((rule) => rule.id),
  });
}

/**
 * The coverage to score a stored analysis with. One stored before coverage
 * was recorded is scored as it was then, every dimension counted; its report
 * (`coverageReport`) says that what it checked was not recorded.
 */
export function storedCoverage(coverage: AnalysisCoverage | undefined | null): AnalysisCoverage {
  return coverage ?? fullCoverage();
}

const list = (items: readonly string[]): string => items.join(', ');

/** The rules that lacked evidence, by what was missing: each reason once, with the rules it stopped. */
/** The pronoun for a list of rules. */
export const they = (rules: readonly string[]): string => (rules.length === 1 ? 'it' : 'they');

export function evidenceGaps(coverage: Pick<AnalysisCoverage, 'evidenceSkipped'>): Array<[reason: string, rules: string[]]> {
  return byReason(coverage.evidenceSkipped ?? []);
}

/** The rules that ran on evidence that shows only what is there, grouped by what was short: one entry per reason. */
export function partialGaps(coverage: Pick<AnalysisCoverage, 'evidencePartial'>): Array<[reason: string, rules: string[]]> {
  return byReason(coverage.evidencePartial ?? []);
}

function byReason(items: ReadonlyArray<{ ruleId: string; reason: string }>): Array<[reason: string, rules: string[]]> {
  const byReason = new Map<string, string[]>();
  for (const skip of items) {
    const rules = byReason.get(skip.reason) ?? [];
    if (!rules.includes(skip.ruleId)) rules.push(skip.ruleId);
    byReason.set(skip.reason, rules);
  }
  return [...byReason.entries()];
}

/**
 * What ran, in one sentence, for every surface that shows a number computed
 * from findings. Says nothing more than "all rules ran" when they did.
 */
export function describeCoverage(coverage: AnalysisCoverage): string {
  // what was asked outside the repository is part of what the analysis checked, and is said with it
  const asked = (coverage.asked ?? []).map((sentence) => ` ${sentence}`).join('');
  const partial = partialGaps(coverage);
  if (coverage.complete && partial.length === 0) return `All ${coverage.rules.total} rules ran.${asked}`;
  const parts = [coverage.complete ? `All ${coverage.rules.total} rules ran` : `${coverage.rules.run} of ${coverage.rules.total} rules ran`];
  if (coverage.failed.length > 0) parts.push(`failed: ${list(coverage.failed.map((f) => f.id))}`);
  if (coverage.notRun.length > 0) parts.push(`left out: ${list(coverage.notRun)}`);
  if (coverage.disabledRules.length > 0) parts.push(`turned off: ${list(coverage.disabledRules)}`);
  // one part for each thing that was missing, with the rules it stopped and those that ran on less of it: said once, not once per rule
  const ranOnPart = new Map(partial);
  for (const [reason, rules] of evidenceGaps(coverage)) {
    const ran = ranOnPart.get(reason);
    ranOnPart.delete(reason);
    parts.push(ran ? `${reason}: ${list(rules)} did not run, and ${list(ran)} ran but what ${they(ran)} did not find was not checked` : `${reason}: ${list(rules)}`);
  }
  // ran, on less than they read: what they found is there, what they did not find was not checked
  for (const [reason, rules] of ranOnPart) parts.push(`${reason}: ${list(rules)} ran, but what ${they(rules)} did not find was not checked`);
  return `${parts.join('; ')}.${asked}`;
}

/**
 * Whether a clean absence of findings is conclusive for the checks represented by
 * this run. Analyzer failures, rules skipped for missing required evidence and
 * rules that ran on evidence that shows only what is there make it inconclusive;
 * intentionally left-out analyzers and disabled rules remain separately visible in
 * coverage.
 */
export function isConclusive(coverage: AnalysisCoverage): boolean {
  return coverage.failed.length === 0 && (coverage.evidenceSkipped ?? []).length === 0 && (coverage.evidencePartial ?? []).length === 0;
}

/** Coverage as every surface reports it (API, CLI --json, MCP): one shape. */
export interface CoverageReport {
  /** Whether the analysis recorded what it checked (one stored before the record existed did not). */
  recorded: boolean;
  /** Every rule ran; null when not recorded. */
  complete: boolean | null;
  /** No analyzer failed, no rule lacked required evidence and none ran on part of it; null when not recorded. */
  conclusive: boolean | null;
  /** Rules that ran, of the rules the product has; null when not recorded. */
  rules: { run: number; total: number } | null;
  /** Analyzers that could not finish, and why. */
  failed: Array<{ id: string; error: string }>;
  /** Analyzers left out on purpose. */
  not_run: string[];
  /** Rules turned off. */
  disabled_rules: string[];
  /** Rules skipped because required evidence was unavailable, in the report's own spelling. */
  evidence_skipped: Array<{ rule_id: string; need_id: string; state: EvidenceCoverageSkip['state']; reason: string }>;
  /** Rules that ran on evidence that shows what is there but not what is not: what they did not find was not checked. */
  evidence_partial: Array<{ rule_id: string; need_id: string; reason: string }>;
  /** What the analysis asked outside the repository, each in a sentence. */
  asked: string[];
  /** All of it, in words. */
  summary: string;
}

/** What is said of an analysis stored before coverage was recorded. */
export const COVERAGE_NOT_RECORDED = 'What this analysis checked was not recorded (it ran before that was kept).';

/** The report of a coverage record; a missing record is said to be missing, never assumed complete. */
export function coverageReport(coverage: AnalysisCoverage | undefined | null): CoverageReport {
  if (!coverage) {
    return { recorded: false, complete: null, conclusive: null, rules: null, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], summary: COVERAGE_NOT_RECORDED };
  }
  return {
    recorded: true,
    complete: coverage.complete,
    conclusive: isConclusive(coverage),
    rules: coverage.rules,
    failed: coverage.failed,
    not_run: coverage.notRun,
    disabled_rules: coverage.disabledRules,
    evidence_skipped: (coverage.evidenceSkipped ?? []).map((skip) => ({ rule_id: skip.ruleId, need_id: skip.needId, state: skip.state, reason: skip.reason })),
    evidence_partial: (coverage.evidencePartial ?? []).map((p) => ({ rule_id: p.ruleId, need_id: p.needId, reason: p.reason })),
    asked: coverage.asked ?? [],
    summary: describeCoverage(coverage),
  };
}
