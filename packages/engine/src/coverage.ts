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
 * And the rules that read code read only code that was read: a source file
 * in a language Recurrsive does not parse (or one it could not parse) was
 * not looked at by them, so the analysis says how much of the project's
 * source was read (`code`), and is not complete while some was not.
 *
 * A fifth case is not one of them: a rule that reads evidence gathered only
 * when an analysis asks for it (the lookup of known vulnerabilities, which
 * sends what a project installs to a third party) is **no part** of an
 * analysis that did not ask. It is not counted among that analysis's rules,
 * so "all rules ran" stays true of it.
 */

import { ANALYZER_DEFINITIONS, isOptIn, standingRules, unreadByLanguage, type CodeRead } from '@recurrsive/analyzers';
import { appendAll, parsedLanguageNames, plural, type EvidenceState, type MaturityDimension, inTextOrder, counted } from '@recurrsive/core';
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

/** A rule that was no part of an analysis: it reads evidence the analysis did not ask for. */
export interface RuleNotAsked {
  ruleId: string;
  needId: string;
  reason: string;
}

/** Files one rule could not judge in an analysis, and why. */
export interface RuleNotAssessed {
  ruleId: string;
  files: string[];
  reason: string;
}

/** A file nothing was read of, and why, as a person reads it. */
export interface UnreadableFile {
  file: string;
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
  /** Rules skipped because declared required evidence was not available. Absent in coverage recorded before it was. */
  evidenceSkipped?: EvidenceCoverageSkip[];
  /** Rules that ran on evidence that shows what is there but not what is not: what they did not find was not checked. Absent in coverage recorded before it was. */
  evidencePartial?: EvidencePartial[];
  /** Files a rule ran over but could not judge, and why: a finding that left them was not fixed. Absent when every rule judged every file it reads. */
  notAssessed?: RuleNotAssessed[];
  /**
   * What the analysis asked outside the repository, each in a sentence (the
   * lookup of known vulnerabilities: which database, about how many package
   * versions). Absent when it asked nothing.
   */
  asked?: string[];
  /**
   * The rules that were no part of the analysis, each reading evidence it
   * did not ask for (the lookup of known vulnerabilities, which sends what a
   * project installs to an advisory database). They are not in `rules`, and
   * are named beside it. Absent when the analysis had every rule, and in
   * coverage recorded before it was kept.
   */
  notAsked?: RuleNotAsked[];
  /** For each health dimension: its rules that ran, of its rules. */
  dimensions: Record<MaturityDimension, { run: number; total: number }>;
  /** Every rule ran, and the rules that read code read all of the project's source. */
  complete: boolean;
  /**
   * The project's source files (product code in a programming language), how
   * many of them the rules that read code read, and those they did not by
   * language; where there is no code Recurrsive knows, the files of kinds
   * nobody lists (`unknown`, by extension). Absent in coverage recorded
   * before it was.
   */
  code?: { files: number; read: number; unread: Record<string, number>; unknown?: Record<string, number> };
  /**
   * The files that could not be read though Recurrsive reads their kind (a
   * parser failed on one, or it held the reader longer than a file is
   * given), whatever their role: how many, and the first
   * {@link UNREADABLE_KEPT} of them by name, each with why. Absent when
   * every file was read, and in coverage recorded before it was.
   */
  unreadable?: { count: number; files: UnreadableFile[] };
  /**
   * Lines of product source code that was read (not tests, fixtures,
   * scripts, generated or vendored files, nor files in a language that is
   * not parsed): the size the health index divides its points over.
   * Absent in coverage recorded before it was, when the index uses the size
   * its scale is set for.
   */
  productLines?: number;
}

/** The dimension each rule reports to. */
const RULE_DIMENSION: ReadonlyMap<string, MaturityDimension> = new Map(
  ANALYZER_DEFINITIONS.flatMap((a) => a.rules.flatMap((r) => {
    const dimension = CATEGORY_DIMENSION[r.category];
    return dimension ? [[r.id, dimension] as const] : [];
  })),
);

/** What a run records of itself: what ran and failed, and what each rule could or could not read. */
interface RunRecord {
  analyzers: { run: readonly string[]; failed: ReadonlyArray<{ id: string; error: string }> };
  rulesRun: readonly string[];
  evidenceSkipped?: readonly EvidenceCoverageSkip[];
  /**
   * Rules that were no part of this run, reading evidence it did not ask for,
   * each with why. Left out, they are the opt-in rules that neither ran nor
   * lacked evidence.
   */
  notAsked?: readonly RuleNotAsked[];
  asked?: readonly string[];
  evidencePartial?: readonly EvidencePartial[];
  notAssessed?: readonly RuleNotAssessed[];
  /** Lines of product source code the analysis read. */
  productLines?: number;
  /** The project's source, by whether the rules that read code read it. */
  code?: CodeRead;
  /** What a reader gave nothing of, once for each reason. */
  unreadable?: ReadonlyArray<{ file: string; error: string }>;
}

/** How many unreadable files are kept by name: a repository can hold thousands, and each run keeps its coverage. */
export const UNREADABLE_KEPT = 50;

/** The files that could not be read, each once with every reason it was given. */
function unreadableOf(files: ReadonlyArray<{ file: string; error: string }>): NonNullable<AnalysisCoverage['unreadable']> {
  const reasons = new Map<string, string[]>();
  for (const { file, error } of files) {
    const same = reasons.get(file);
    if (!same) reasons.set(file, [error]);
    else if (!same.includes(error)) same.push(error);
  }
  const named = [...reasons].map(([file, why]) => ({ file, reason: why.join('; ') })).sort((a, b) => inTextOrder(a.file, b.file));
  return { count: named.length, files: named.slice(0, UNREADABLE_KEPT) };
}

type RuleDefinition = (typeof ANALYZER_DEFINITIONS)[number]['rules'][number];

/** The rules of the run counted: how many ran of how many it had, by health dimension too, and those turned off. */
function countRules(run: RunRecord, skippedRuleIds: ReadonlySet<string>): Pick<AnalysisCoverage, 'rules' | 'disabledRules' | 'dimensions'> {
  const ran = new Set(run.analyzers.run);
  const rulesRun = new Set(run.rulesRun);
  const dimensions = Object.fromEntries(HEALTH_DIMENSIONS.map((d) => [d, { run: 0, total: 0 }])) as Record<MaturityDimension, { run: number; total: number }>;
  const counted = { run: 0, total: 0 };
  const disabledRules: string[] = [];
  const notAskedFor = run.notAsked ? new Set(run.notAsked.map((rule) => rule.ruleId)) : undefined;
  const outside = (rule: RuleDefinition): boolean => notAskedFor
    ? notAskedFor.has(rule.id)
    : isOptIn(rule) && !rulesRun.has(rule.id) && !skippedRuleIds.has(rule.id);
  for (const analyzer of ANALYZER_DEFINITIONS) {
    for (const rule of analyzer.rules.filter((r) => !outside(r))) {
      const dimension = RULE_DIMENSION.get(rule.id);
      const tally = dimension ? dimensions[dimension] : { run: 0, total: 0 };
      counted.total++;
      tally.total++;
      if (rulesRun.has(rule.id)) {
        counted.run++;
        tally.run++;
      } else if (ran.has(analyzer.id) && !skippedRuleIds.has(rule.id)) {
        disabledRules.push(rule.id);
      }
    }
  }
  return { rules: counted, disabledRules: disabledRules.sort(), dimensions };
}

const byRuleThenNeed = (a: { ruleId: string; needId: string }, b: { ruleId: string; needId: string }): number => inTextOrder(a.ruleId, b.ruleId) || inTextOrder(a.needId, b.needId);

/** Coverage of a run, including rules skipped because their declared evidence was unavailable. */
export function coverageOf(run: RunRecord): AnalysisCoverage {
  const ran = new Set(run.analyzers.run);
  const failed = new Set(run.analyzers.failed.map((f) => f.id));
  const evidenceSkipped = [...(run.evidenceSkipped ?? [])];
  const { rules, disabledRules, dimensions } = countRules(run, new Set(evidenceSkipped.map((skip) => skip.ruleId)));
  const notAssessed = (run.notAssessed ?? []).map((n) => ({ ...n, files: [...n.files].sort() })).sort((a, b) => inTextOrder(a.ruleId, b.ruleId));
  return {
    rules,
    failed: run.analyzers.failed.map((f) => ({ id: f.id, error: f.error })),
    notRun: ANALYZER_DEFINITIONS.map((a) => a.id).filter((id) => !ran.has(id) && !failed.has(id)),
    disabledRules,
    evidenceSkipped: evidenceSkipped.sort(byRuleThenNeed),
    evidencePartial: [...(run.evidencePartial ?? [])].sort(byRuleThenNeed),
    ...(run.asked && run.asked.length > 0 ? { asked: [...run.asked] } : {}),
    ...(run.notAsked && run.notAsked.length > 0 ? { notAsked: [...run.notAsked].sort(byRuleThenNeed) } : {}),
    ...(notAssessed.length > 0 ? { notAssessed } : {}),
    dimensions,
    complete: rules.run === rules.total && (run.code === undefined || run.code.read === run.code.files),
    ...(run.code ? { code: { files: run.code.files, read: run.code.read, unread: { ...run.code.unread }, ...(run.code.unknown ? { unknown: { ...run.code.unknown } } : {}) } } : {}),
    ...(run.unreadable && run.unreadable.length > 0 ? { unreadable: unreadableOf(run.unreadable) } : {}),
    ...(run.productLines !== undefined ? { productLines: run.productLines } : {}),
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

/** Rules named in a sentence: all of them when few, the first of them and how many more when many share one reason. */
const RULES_NAMED = 4;
export const namedRules = (items: readonly string[]): string => (items.length > RULES_NAMED + 1
  ? `${items.slice(0, RULES_NAMED).join(', ')} and ${counted(items.length - RULES_NAMED)} more`
  : items.join(', '));
const list = namedRules;

/**
 * The source files the rules that read code did not read, in a sentence;
 * nothing when all were read, or none was (then the rules did not run, and
 * their reason says it).
 */
export function unreadCode(coverage: Pick<AnalysisCoverage, 'code'>): string | undefined {
  const code = coverage.code;
  if (!code || code.read === code.files || code.read === 0) return undefined;
  const unread = code.files - code.read;
  return `${counted(unread)} of ${plural(code.files, 'source file')} ${unread === 1 ? 'was' : 'were'} not read by the rules that read code (${unreadByLanguage(code.unread)}; Recurrsive reads ${parsedLanguageNames()})`;
}

/** Unreadable files named in a sentence; the record holds more. */
const UNREADABLE_NAMED = 3;

/** The files that could not be read, in a sentence: the first of them by name with why, and how many more. Nothing when all were. */
export function describeUnreadable(coverage: Pick<AnalysisCoverage, 'unreadable'>): string | undefined {
  const { count = 0, files = [] } = coverage.unreadable ?? {};
  if (count === 0) return undefined;
  const named = files.slice(0, UNREADABLE_NAMED).map((f) => `${f.file} (${f.reason})`).join(', ');
  return `${plural(count, 'file')} could not be read: ${named}${count > UNREADABLE_NAMED ? ` and ${counted(count - UNREADABLE_NAMED)} more` : ''}`;
}

/** The pronoun for a list of rules. */
export const they = (rules: readonly string[]): string => (rules.length === 1 ? 'it' : 'they');

/** The rules that lacked evidence, by what was missing: each reason once, with the rules it stopped. */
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
 * The rules that were no part of the analysis, in a sentence for each thing
 * that was not asked for: the count beside them is of the rules the analysis
 * had, and a reader who knows the product has one more is told which, and why.
 */
export function describeNotAsked(coverage: Pick<AnalysisCoverage, 'notAsked'>): string[] {
  return byReason(coverage.notAsked ?? []).map(([reason, rules]) => `${plural(rules.length, 'more rule')} ${rules.length === 1 ? 'was' : 'were'} no part of this analysis (${reason}): ${list(rules)}.`);
}

/**
 * What ran, in one sentence, for every surface that shows a number computed
 * from findings. Says nothing more than "all rules ran" when they did.
 */
export function describeCoverage(coverage: AnalysisCoverage): string {
  // what was asked outside the repository is part of what the analysis checked, and is said with it; so is what was not asked
  const asked = [...(coverage.asked ?? []), ...describeNotAsked(coverage)].map((sentence) => ` ${sentence}`).join('');
  const partial = partialGaps(coverage);
  // said once for the rules that could not judge the same files for the same reason, not once per rule
  const together = new Map<string, { rules: string[]; files: number; reason: string }>();
  for (const n of coverage.notAssessed ?? []) {
    const key = `${n.reason}\0${n.files.join('\0')}`;
    const same = together.get(key);
    if (same) same.rules.push(n.ruleId);
    else together.set(key, { rules: [n.ruleId], files: n.files.length, reason: n.reason });
  }
  const unjudged = [...together.values()].map((n) => `${list(n.rules)} could not judge ${plural(n.files, 'file')}: ${n.reason}`);
  const unreadable = describeUnreadable(coverage);
  if (coverage.complete && partial.length === 0 && unjudged.length === 0 && !unreadable) return `All ${coverage.rules.total} rules ran.${asked}`;
  const parts = [coverage.rules.run === coverage.rules.total ? `All ${coverage.rules.total} rules ran` : `${counted(coverage.rules.run)} of ${counted(coverage.rules.total)} rules ran`];
  const unread = unreadCode(coverage);
  if (unread) parts.push(unread);
  if (unreadable) parts.push(unreadable);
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
  // ran, and could not judge some files: what is not found there was not checked
  appendAll(parts, unjudged);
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

/** A rule, what it needs that the analysis did not have (or had in part), and why. */
export interface RuleNeed {
  rule_id: string;
  need_id: string;
  reason: string;
}

/** Coverage as every surface reports it (API, CLI --json, MCP): one shape. */
export interface CoverageReport {
  /** Whether the analysis recorded what it checked (one stored before the record existed did not). */
  recorded: boolean;
  /** Every rule ran; null when not recorded. */
  complete: boolean | null;
  /** No analyzer failed, no rule lacked required evidence and none ran on part of it; null when not recorded. */
  conclusive: boolean | null;
  /** Rules that ran, of the rules the analysis had (every rule, less those in `not_asked`); null when not recorded. */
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
  evidence_partial: RuleNeed[];
  /** What the analysis asked outside the repository, each in a sentence. */
  asked: string[];
  /** Rules that were no part of the analysis, reading evidence it did not ask for: not counted in `rules`, and named here. */
  not_asked: RuleNeed[];
  /** Files a rule ran over but could not judge, and why: what it did not find there was not checked. */
  not_assessed: Array<{ rule_id: string; files: string[]; reason: string }>;
  /** The project's source files, how many the rules that read code read, and those they did not by language; null when not recorded. */
  code: { files: number; read: number; unread: Record<string, number>; unknown?: Record<string, number> } | null;
  /** The files that could not be read, whatever their role: how many, and the first of them by name with why; null when every file was, or it was not recorded. */
  unreadable: { count: number; files: UnreadableFile[] } | null;
  /** Lines of product source code the analysis read (what the health index is divided over); null when not recorded. */
  product_lines: number | null;
  /** All of it, in words. */
  summary: string;
}

/** What is said of an analysis stored before coverage was recorded. */
export const COVERAGE_NOT_RECORDED = 'What this analysis checked was not recorded (it ran before that was kept).';

/** The report of a coverage record; a missing record is said to be missing, never assumed complete. */
export function coverageReport(coverage: AnalysisCoverage | undefined | null): CoverageReport {
  if (!coverage) {
    return { recorded: false, complete: null, conclusive: null, rules: null, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], not_asked: [], not_assessed: [], code: null, unreadable: null, product_lines: null, summary: COVERAGE_NOT_RECORDED };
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
    not_asked: (coverage.notAsked ?? []).map((rule) => ({ rule_id: rule.ruleId, need_id: rule.needId, reason: rule.reason })),
    not_assessed: (coverage.notAssessed ?? []).map((n) => ({ rule_id: n.ruleId, files: n.files, reason: n.reason })),
    code: coverage.code ?? null,
    unreadable: coverage.unreadable ?? null,
    product_lines: coverage.productLines ?? null,
    summary: describeCoverage(coverage),
  };
}
