/**
 * What a change does, before it lands: the findings it introduces, the ones
 * it removes and the ones it takes out with a suppression, judged against its
 * base by the same rules, and its verdict by the gate's own thresholds.
 *
 * The base commit is analyzed in a temporary git worktree and the head is the
 * working tree as it stands (uncommitted edits included), so a person before
 * a push, a coding agent between two edits and a CI job on a pull request ask
 * the same question and get the same answer. Findings are matched by their
 * stable IDs (a rule and its key, never a line number), so code that moved
 * is not a new finding.
 *
 * Rules that read the git history are not judged on a change: what they find
 * is the branch's history, not the code the change wrote (a fix commit makes
 * its file "keep needing fixes"). Both sides are analyzed without the history
 * and without the vulnerability lookup, which would send the lockfiles out.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { VERSION, inTextOrder, keepCode, knownName, levelAdded, placeNames, placesAtOrAbove, placesShownWith, plural, whyNoCode, type CodePlace, type Finding, type GateRulesInForce, type KeptCode, type KnownName, type ProjectFacts, type Severity, counted } from '#core';
import { allRules } from '#analyzers';
import { caseOf, type OpportunityCase } from '#opportunities';
import { atCommit } from './at-commit.js';
import { readCheckoutLines } from './checkout.js';
import { describeGateRules, gateLevelOf } from './gate.js';
import { git, gitLine } from './git.js';
import { analyzeProject, type AnalyzeOptions } from './pipeline.js';
import type { SuppressedLocation } from './suppressions.js';

/** One finding as a change moves it: its occurrences at the base and at the head. */
export interface FindingChange {
  /** The finding's stable ID (its rule and key): the same finding across commits. */
  id: string;
  rule: string;
  title: string;
  severity: Severity;
  category: Finding['category'];
  /** How many places it has at `severity` or above, at the base and at the head. */
  before: number;
  after: number;
  /** All the places it has at the head, when `severity` is not the least severe of them: `before` and `after` then count some of its places. */
  among?: number;
  /** Where it is at the head; for one the change removed, where it was at the base. */
  locations: Array<{ file: string; line?: number }>;
  /** For a finding that is gone: what no analysis can see of the fix, and a person has to do or look at. */
  check_yourself?: string;
  /** For an introduced finding: whether the gate's rules fail or warn on it. */
  gate?: 'fail' | 'warn';
  /** For an introduced finding, what a person needs to act on it where they read it. The most severe have it; the rest are a line each. */
  detail?: IntroducedDetail;
}

/** An introduced finding in full: what is wrong, the code there, and how to fix it. */
export interface IntroducedDetail extends OpportunityCase {
  /** The places are those on lines the change wrote, or reached by one it wrote (a new route into an old query); false when none is, and they are all of the finding's. */
  on_written_lines: boolean;
  fix: string | null;
  known_as: KnownName[];
  /** Why some places have no code, when some have none. */
  code_note: string | null;
}

/** What an analysis of one side needs to keep, for the comparison and for a later run (a base is analyzed once). */
export interface SideAnalysis {
  findings: Finding[];
  suppressions: SuppressedLocation[];
  /** Files each rule ran over but could not judge, by rule. */
  notAssessed: Record<string, string[]>;
  /** Analyzers that did not finish: what they would have found is unknown. */
  failed: string[];
  /** Imports of the project's own files that lead to none. */
  nowhere: ImportOfNothing[];
}

/** An import of a file of the project that is not there. */
export interface ImportOfNothing {
  file: string;
  specifier: string;
}

export interface ChangeReport {
  base: { ref: string; commit: string };
  /** The head: its commit, and the files the working tree changes on top of it (relative to the analyzed directory). */
  head: { commit: string | null; uncommitted: string[] };
  introduced: FindingChange[];
  fixed: FindingChange[];
  /** Findings the change took out with a suppression written in it: a decision, not a fix. */
  suppressed: FindingChange[];
  /** Findings that left files their rule could no longer judge at the head (it was not fixed: the rule cannot see it). */
  noLongerAssessed: FindingChange[];
  /** Findings in files their rule could not judge at the base: the change let the rule see them, it did not write them. */
  newlyAssessed: FindingChange[];
  /** Imports that lead to no file, and led to one or were not there before the change: no rule's to judge, and code that does not run. */
  leadsNowhere: ImportOfNothing[];
  /** Rules not judged on a change (they read the history, not the code), and why. */
  notJudged: { rules: string[]; reason: string };
  verdict: 'pass' | 'fail';
  /** Why the verdict is what it is, one sentence each. */
  reasons: string[];
  /** The gate rules the introduced findings were judged by, as every surface says them. */
  rules: string;
  summary: string;
}

const NOT_JUDGED_REASON = 'they read the git history, which judges the branch, not the code the change wrote';

/** What was not asked of a change, in a sentence; '' when everything was. Which rules those are is in the report's data. */
export function notJudgedLine({ notJudged }: Pick<ChangeReport, 'notJudged'>): string {
  const n = notJudged.rules.length;
  return n === 0 ? '' : `${plural(n, 'rule that reads', 'rules that read')} the git history ${n === 1 ? 'is' : 'are'} not asked of a change: ${n === 1 ? 'it judges' : 'they judge'} the branch.`;
}

/** The imports a change leaves leading to no file, in a sentence; '' when there are none. */
export function leadsNowhereLine({ leadsNowhere: its }: Pick<ChangeReport, 'leadsNowhere'>): string {
  const [first] = its;
  if (!first) return '';
  return `${plural(its.length, 'import leads', 'imports lead')} to no file: ${its.slice(0, 3).map((i) => `${i.file} imports \`${i.specifier}\``).join(', ')}${its.length > 3 ? ` and ${plural(its.length - 3, 'more')}` : ''}.`;
}

/** Imports of the project's own files that lead to none of them, as the analysis read them. */
function importsOfNothing({ imports, files }: Pick<ProjectFacts, 'imports' | 'files'>): ImportOfNothing[] {
  const there = new Set(files.map((f) => f.path));
  return imports
    // What is no code (a style, a picture) is resolved by nobody here, and is there or not by its path
    .filter((i) => i.kind === 'relative' && i.resolved === undefined && !i.samePackage && !there.has(posix.join(posix.dirname(i.file), i.specifier)))
    .map(({ file, specifier }) => ({ file, specifier }));
}

/** Rules whose findings depend on the history rather than the code. */
export function historyRules(): string[] {
  return allRules().filter((r) => (r.needs ?? []).some((n) => n.startsWith('git.history'))).map((r) => r.id).sort();
}

/** Whether a rule is asked of a change: one that rests on the code alone. The git history and the advisories on a package are not read for one. */
export const isAskedOfAChange = (ruleId: string): boolean => (allRules().find((r) => r.id === ruleId)?.needs ?? []).every((need) => need.startsWith('code'));

const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const severityRank = (s: Severity): number => SEVERITIES.indexOf(s);
const occurrencesOf = (f: Finding): number => (typeof f.metadata?.['occurrences'] === 'number' ? f.metadata['occurrences'] : f.locations.length);
const ruleOfFinding = (f: Finding): string => (typeof f.metadata?.['rule_id'] === 'string' ? f.metadata['rule_id'] : f.analyzer_id);
const placesOf = (f: Finding): FindingChange['locations'] =>
  f.locations.slice(0, 20).map((l) => ({ file: l.file, ...(l.start_line !== undefined ? { line: l.start_line } : {}) }));

/** How many places a finding has at each severity or above, the most severe first. */
function placesOfFinding(f: Finding | undefined): number[] {
  if (!f) return SEVERITIES.map(() => 0);
  const of = f.locations.map((l) => l.severity ?? f.severity);
  // What it counts beyond the places it names is as severe as it is
  for (let more = occurrencesOf(f) - of.length; more > 0; more--) of.push(f.severity);
  return placesAtOrAbove(of);
}

/**
 * How a change moved a finding: the most severe level at which it has more
 * places than it had, or else the most severe at which it has fewer.
 * Undefined when it has as many at every level.
 */
function moved(base: Finding | undefined, head: Finding | undefined): { severity: Severity; before: number; after: number; grew: boolean } | undefined {
  const [was, now] = [placesOfFinding(base), placesOfFinding(head)];
  const added = levelAdded(was, now);
  const grew = added ? SEVERITIES.indexOf(added) : -1;
  const level = grew >= 0 ? grew : now.findIndex((n, at) => n < was[at]!);
  return level < 0 ? undefined : { severity: SEVERITIES[level]!, before: was[level]!, after: now[level]!, grew: grew >= 0 };
}

function changeOf(f: Finding, at: { severity: Severity; before: number; after: number }, head: Finding | undefined): FindingChange {
  const all = head ? occurrencesOf(head) : 0;
  return {
    id: f.id, rule: ruleOfFinding(f), title: f.title, severity: at.severity, category: f.category, before: at.before, after: at.after,
    ...(all > at.after ? { among: all } : {}), locations: placesOf(f),
  };
}

/** Suppressions applied, by rule and file: a change that adds one there took a finding out by a decision. */
function suppressionCounts(applied: readonly SuppressedLocation[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of applied) counts.set(`${a.rule_id}\0${a.file}`, (counts.get(`${a.rule_id}\0${a.file}`) ?? 0) + 1);
  return counts;
}

/**
 * Compare the two sides of a change: what it introduces (a finding the base
 * did not have, more places of one, or a place of one made more severe: a
 * new route into an old shell command), what it fixes (one gone, fewer
 * places, or a place made less severe) and what it suppresses (fewer, where
 * it wrote a suppression), and judge what it introduces by the gate's
 * thresholds. One measure says all of these: how many places a finding has
 * at each severity or above.
 */
export function compareChange(base: SideAnalysis, head: SideAnalysis, gate: GateRulesInForce, notJudged: readonly string[] = historyRules()): Omit<ChangeReport, 'base' | 'head' | 'summary'> {
  const skip = new Set(notJudged);
  const judged = (f: Finding): boolean => !skip.has(ruleOfFinding(f));
  const atBase = new Map(base.findings.filter(judged).map((f) => [f.id, f]));
  const atHead = new Map(head.findings.filter(judged).map((f) => [f.id, f]));
  const suppressedBefore = suppressionCounts(base.suppressions);
  const suppressedAfter = suppressionCounts(head.suppressions);
  const newlySuppressed = (f: Finding): boolean => f.locations.some((l) => {
    const key = `${ruleOfFinding(f)}\0${l.file}`;
    return (suppressedAfter.get(key) ?? 0) > (suppressedBefore.get(key) ?? 0);
  });
  // A finding in a file its rule could not judge on one side says nothing about the change there
  const unjudgedIn = (side: SideAnalysis) => {
    const byRule = new Map(Object.entries(side.notAssessed).map(([rule, files]) => [rule, new Set(files)]));
    return (f: Finding): boolean => f.locations.some((l) => byRule.get(ruleOfFinding(f))?.has(l.file) ?? false);
  };
  const unjudgedAtBase = unjudgedIn(base);
  const unjudgedAtHead = unjudgedIn(head);

  const introduced: FindingChange[] = [];
  const newlyAssessed: FindingChange[] = [];
  for (const f of atHead.values()) {
    const at = moved(atBase.get(f.id), f);
    if (!at?.grew) continue;
    if (unjudgedAtBase(f)) {
      newlyAssessed.push(changeOf(f, at, f));
      continue;
    }
    // Judged at the severity of what it added, not of what the finding already had
    const judgedLevel = gateLevelOf(gate.rules, { rule: ruleOfFinding(f), category: f.category, severity: at.severity }, 'added');
    introduced.push({ ...changeOf(f, at, f), ...(judgedLevel ? { gate: judgedLevel.level } : {}) });
  }
  const fixed: FindingChange[] = [];
  const suppressed: FindingChange[] = [];
  const noLongerAssessed: FindingChange[] = [];
  for (const f of atBase.values()) {
    const now = atHead.get(f.id);
    const at = moved(f, now);
    // One that grew at any severity is what the change introduces, whatever else of it went
    if (!at || at.grew) continue;
    const bucket = newlySuppressed(f) ? suppressed : unjudgedAtHead(f) ? noLongerAssessed : fixed;
    const checkYourself = f.metadata?.['check_yourself'];
    bucket.push({ ...changeOf(now ?? f, at, now), ...(bucket === fixed && typeof checkYourself === 'string' ? { check_yourself: checkYourself } : {}) });
  }
  const bySeverity = (a: FindingChange, b: FindingChange): number => severityRank(a.severity) - severityRank(b.severity) || inTextOrder(a.rule, b.rule) || inTextOrder(a.id, b.id);
  for (const list of [introduced, fixed, suppressed, noLongerAssessed, newlyAssessed]) list.sort(bySeverity);

  const was = new Set(base.nowhere.map((i) => `${i.file}\0${i.specifier}`));
  const leadsNowhere = head.nowhere.filter((i) => !was.has(`${i.file}\0${i.specifier}`));

  const reasons: string[] = [];
  const failing = introduced.filter((c) => c.gate === 'fail');
  if (failing.length > 0) reasons.push(`It introduces ${plural(failing.length, 'finding')} the gate fails on.`);
  const unfinished = [...new Set([...base.failed, ...head.failed])].sort();
  if (unfinished.length > 0) {
    reasons.push(`${plural(unfinished.length, 'analyzer')} did not finish (${unfinished.join(', ')}): what ${unfinished.length === 1 ? 'it' : 'they'} would have found is unknown, so the change cannot pass.`);
  }
  return {
    introduced, fixed, suppressed, noLongerAssessed, newlyAssessed, leadsNowhere,
    notJudged: { rules: [...skip].sort(), reason: NOT_JUDGED_REASON },
    verdict: reasons.length > 0 ? 'fail' : 'pass',
    reasons,
    rules: describeGateRules(gate),
  };
}


/** What a person has to do or look at of what a change fixed, for no analysis sees it: each once. */
export const toCheckYourself = (fixed: readonly FindingChange[]): string[] => [...new Set(fixed.flatMap((c) => c.check_yourself ?? []))];

/** One sentence for what a change does, as every surface says it. */
export function describeChange(report: Pick<ChangeReport, 'introduced' | 'fixed' | 'suppressed' | 'noLongerAssessed' | 'newlyAssessed' | 'verdict' | 'reasons'>): string {
  const parts: string[] = [];
  const failing = report.introduced.filter((c) => c.gate === 'fail').length;
  const warning = report.introduced.filter((c) => c.gate === 'warn').length;
  const judged = [failing > 0 ? `${failing} the gate fails on` : '', warning > 0 ? `${warning} it warns on` : ''].filter(Boolean).join(', ');
  parts.push(report.introduced.length === 0 ? 'introduces no finding' : `introduces ${plural(report.introduced.length, 'finding')}${judged ? ` (${judged})` : ''}`);
  if (report.fixed.length > 0) parts.push(`fixes ${plural(report.fixed.length, 'finding')}`);
  if (report.suppressed.length > 0) parts.push(`suppresses ${plural(report.suppressed.length, 'finding')}`);
  const last = parts.pop()!;
  const what = parts.length > 0 ? `${parts.join(', ')} and ${last}` : last;
  // What a rule could not judge on one side is said, and counted neither way
  const seen = [
    report.noLongerAssessed.length > 0 ? `${plural(report.noLongerAssessed.length, 'finding')} can no longer be judged (not counted as fixed)` : '',
    report.newlyAssessed.length > 0 ? `${plural(report.newlyAssessed.length, 'finding')} can now be judged (not counted as introduced)` : '',
  ].filter(Boolean);
  const said = seen.join('; ');
  const unjudged = said ? ` ${said.charAt(0).toUpperCase()}${said.slice(1)}.` : '';
  return `This change ${what}.${unjudged} ${report.verdict === 'pass' ? 'It passes.' : `It does not pass: ${report.reasons.join(' ')}`}`;
}

export interface ChangeOptions {
  /** The base: a branch, tag or commit. Left out: where HEAD leaves the default branch (`origin/HEAD`, else `main` or `master`), or HEAD itself. */
  base?: string;
  /** How both sides are analyzed (the analyzers and disabled rules of the project); history and the vulnerability lookup are never read for a change. */
  analyze?: Pick<AnalyzeOptions, 'analyzers' | 'analyzerIds' | 'disabledRules' | 'gate' | 'factCacheFile'>;
  /** Analyses of base commits, kept by key: a commit analyzed by the same rules gives the same findings, so it is analyzed once. */
  cache?: { read(key: string): Promise<SideAnalysis | undefined>; write(key: string, value: SideAnalysis): Promise<void> };
  onStage?: (stage: 'base' | 'head', detail: string) => void;
}

/** A change is judged against a commit: where there is none, that is said in words, never as git's own error. */
async function assertHasCommits(root: string): Promise<void> {
  const inside = await gitLine(root, ['rev-parse', '--is-inside-work-tree']).catch(() => '');
  if (inside !== 'true') throw new Error(`${root} is not in a git repository. A change is what the working tree does against a commit, and there is none here to compare it with.`);
  const head = await gitLine(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '');
  if (!head) throw new Error('This repository has no commit yet. A change is what the working tree does against a commit: commit once, then ask again.');
}

/** The base a change is judged against, resolved to a commit. */
export async function changeBase(root: string, base?: string): Promise<{ ref: string; commit: string }> {
  await assertHasCommits(root);
  if (base) return { ref: base, commit: await gitLine(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]).catch(() => { throw new Error(`No commit "${base}" in this repository.`); }) };
  const upstream = await gitLine(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  for (const candidate of [upstream, 'origin/main', 'origin/master', 'main', 'master']) {
    if (!candidate) continue;
    const commit = await gitLine(root, ['merge-base', 'HEAD', candidate]).catch(() => '');
    if (commit) return { ref: `where HEAD leaves ${candidate}`, commit };
  }
  return { ref: 'HEAD', commit: await gitLine(root, ['rev-parse', 'HEAD']) };
}

/**
 * Of imports that lead to no file, those the repository does not ignore. A
 * path it ignores (a build's output, a generated client) is made, not
 * written: it is there when the code runs, and nobody's to commit.
 */
async function notMade(dir: string, nowhere: ImportOfNothing[]): Promise<ImportOfNothing[]> {
  const target = (i: ImportOfNothing): string => posix.join(posix.dirname(i.file), i.specifier);
  // Git answers for paths inside the work tree only, and refuses the whole list for one outside it
  const inside = [...new Set(nowhere.map(target).filter((path) => !path.startsWith('..')))];
  if (inside.length === 0) return nowhere;
  try {
    const ignored = new Set((await git(dir, ['check-ignore', '-z', '--stdin'], inside.join('\0'))).split('\0').filter(Boolean));
    return nowhere.filter((i) => !ignored.has(target(i)));
  } catch {
    return nowhere; // none is ignored (git says so by failing), or this is no work tree
  }
}

/** The key a base analysis is kept under: the commit, and the rules that analyzed it (another build of the rules analyzes again). */
function cacheKey(commit: string, options: ChangeOptions['analyze']): string {
  const rules = allRules().map((r) => [r.id, r.severity, r.precision, r.basis]);
  const selection = { analyzers: options?.analyzerIds ?? null, disabled: [...(options?.disabledRules ?? [])].sort() };
  return createHash('sha256').update(JSON.stringify({ commit, version: VERSION, rules, selection })).digest('hex').slice(0, 32);
}

async function analyzeSide(dir: string, options: ChangeOptions['analyze']): Promise<SideAnalysis & { gate: GateRulesInForce; codeOff: KeptCode['off'] }> {
  const run = await analyzeProject(dir, { ...options, gitHistory: false, vulnerabilities: false });
  const notAssessed = Object.fromEntries((run.coverage.notAssessed ?? []).map((n) => [n.ruleId, n.files]));
  return { findings: run.findings, suppressions: run.suppressions.applied, notAssessed, failed: run.analyzers.failed.map((f) => f.id), nowhere: await notMade(dir, importsOfNothing(run.facts)), gate: run.gate, codeOff: run.code.off };
}

/** A commit of the repository at `root` as a change's base is analyzed: the analysis kept of it, or one made now and kept. */
export async function commitAnalysis(root: string, commit: string, { analyze, cache, onStage }: Omit<ChangeOptions, 'base'> = {}): Promise<SideAnalysis> {
  const key = cacheKey(commit, analyze);
  const kept = await cache?.read(key);
  if (kept) return kept;
  onStage?.('base', `Analyzing the base, ${commit.slice(0, 10)}`);
  const { findings, suppressions, notAssessed, failed, nowhere } = await atCommit(root, commit, (dir) => analyzeSide(dir, analyze));
  const side: SideAnalysis = { findings, suppressions, notAssessed, failed, nowhere };
  await cache?.write(key, side);
  return side;
}

/** The analyses of base commits kept as files of a directory, by key (`<key>.json`). */
export function sidesKeptIn(dir: string): NonNullable<ChangeOptions['cache']> {
  const path = (key: string): string => join(dir, `${key}.json`);
  return {
    read: async (key) => {
      try {
        const kept: unknown = JSON.parse(await readFile(path(key), 'utf-8'));
        const whole = kept && typeof kept === 'object' && 'findings' in kept && Array.isArray(kept.findings)
          && 'suppressions' in kept && Array.isArray(kept.suppressions) && 'failed' in kept && Array.isArray(kept.failed)
          && 'nowhere' in kept && Array.isArray(kept.nowhere)
          && 'notAssessed' in kept && kept.notAssessed !== null && typeof kept.notAssessed === 'object';
        return whole ? (kept as SideAnalysis) : undefined; // another shape is another build's: analyzed again
      } catch {
        return undefined; // not kept yet, or unreadable: the base is analyzed again
      }
    },
    write: async (key, value) => {
      await mkdir(dir, { recursive: true });
      // Its own to forget: what is kept here is no part of the repository, nor of what a change does
      await writeFile(join(dir, '.gitignore'), '*\n', 'utf-8');
      await writeFile(path(key), JSON.stringify(value), 'utf-8');
    },
  };
}

/**
 * The files the working tree at `root` changes on top of its commit: edited, added, deleted or new and not ignored.
 * A submodule counts by the commit it is at; what is edited inside is asked of git there, with that repository's settings.
 */
async function uncommittedFiles(root: string, headCommit: string | null): Promise<string[]> {
  const tracked = headCommit ? await git(root, ['diff', '--name-only', '-z', '--relative', '--ignore-submodules=dirty', 'HEAD', '--', '.']) : await git(root, ['ls-files', '-z', '--cached', '--', '.']);
  const untracked = await git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', '.']);
  return [...new Set([...tracked.split('\0'), ...untracked.split('\0')].filter(Boolean))].sort();
}

/** Where the head was judged, in words: its commit, and what the working tree changes on top of it, named. */
export function headDescription(head: ChangeReport['head'], shown = 3): string {
  if (!head.commit) return 'the working tree';
  const files = head.uncommitted;
  if (files.length === 0) return head.commit.slice(0, 10);
  const named = files.slice(0, shown).join(', ');
  const more = files.length - Math.min(files.length, shown);
  return `${head.commit.slice(0, 10)} with ${plural(files.length, 'uncommitted file')} (${named}${more > 0 ? ` and ${counted(more)} more` : ''})`;
}

/** Introduced findings said in full, at most: more than a person reads of one change; the others are a line each. */
const MOST_IN_FULL = 20;
/** Places of one introduced finding shown with their code, at most. */
const MOST_PLACES = 10;

type Stretch = { from: number; to: number };

/** The lines of each file the working tree wrote since the base: what `git diff` adds, and every line of a file git does not track yet. */
async function linesWritten(root: string, base: string, uncommitted: readonly string[]): Promise<(place: CodePlace) => boolean> {
  // Told to run neither an external diff nor a text conversion, which a repository's configuration can name
  const patch = await git(root, ['diff', '--unified=0', '--relative', '--no-color', '--no-ext-diff', '--no-textconv', '--no-prefix', '--ignore-submodules', base, '--', '.']);
  const written = new Map<string, Stretch[]>();
  let file: string | undefined;
  for (const line of patch.split('\n')) {
    const named = /^\+\+\+ (.*?)\t?$/.exec(line)?.[1];
    if (named !== undefined) written.set(file = named, []);
    const added = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (added && file !== undefined && added[2] !== '0') written.get(file)?.push({ from: Number(added[1]), to: Number(added[1]) + Number(added[2] ?? 1) - 1 });
  }
  const untracked = new Set(uncommitted.filter((f) => !written.has(f)));
  return ({ file: at, start_line: from, end_line: to }) => untracked.has(at) || (from != null && (written.get(at) ?? []).some((s) => from <= s.to && (to ?? from) >= s.from));
}

/** Where the head is on its host, when it is there: a commit no remote has would lead nowhere. */
async function publishedHead(root: string, commit: string | null): Promise<{ repository: string; commit: string } | undefined> {
  if (!commit) return undefined;
  const onRemote = await gitLine(root, ['for-each-ref', '--count=1', '--contains', commit, 'refs/remotes']).catch(() => '');
  const repository = onRemote ? await gitLine(root, ['config', '--get', 'remote.origin.url']).catch(() => '') : '';
  return repository ? { repository, commit } : undefined;
}

/** Gives the introduced findings that are said in full what is wrong, the code of their places (those the change wrote, when it wrote some) and the fix. */
async function addDetail(root: string, base: string, at: ChangeReport['head'], introduced: FindingChange[], head: SideAnalysis & { codeOff: KeptCode['off'] }): Promise<void> {
  const shown = introduced.slice(0, MOST_IN_FULL);
  if (shown.length === 0) return;
  const isWritten = await linesWritten(root, base, at.uncommitted);
  const published = await publishedHead(root, at.commit);
  const uncommitted = new Set(at.uncommitted);
  const byId = new Map(head.findings.map((f) => [f.id, f]));
  const parts = shown.flatMap((change) => {
    const finding = byId.get(change.id);
    if (!finding) return [];
    const written = finding.locations.filter((l) => isWritten(l) || l.way?.some(isWritten));
    return [{ change, finding: written.length > 0 ? { ...finding, locations: written } : finding, onWrittenLines: written.length > 0 }];
  });
  const places = parts.flatMap(({ finding }) => { const first = finding.locations.slice(0, MOST_PLACES); return [...first, ...placesShownWith(first)]; });
  const kept: KeptCode = head.codeOff ? { files: {}, off: head.codeOff } : await keepCode(places, (file) => readCheckoutLines(root, file));
  const rules = new Map(allRules().map((r) => [r.id, r]));
  for (const { change, finding, onWrittenLines } of parts) {
    const said = caseOf(finding, { kept, ...published }, MOST_PLACES);
    // The lines of a file the working tree changed are not the commit's
    for (const place of said.locations) {
      if (uncommitted.has(place.file)) delete place.url;
      for (const step of place.way ?? []) if (uncommitted.has(step.file)) delete step.url;
      if (place.beside && uncommitted.has(place.beside.file)) delete place.beside.url;
    }
    change.detail = {
      ...said, on_written_lines: onWrittenLines, fix: finding.suggested_fix ?? null, known_as: (rules.get(change.rule)?.knownAs ?? []).map(knownName),
      code_note: whyNoCode(said.locations, kept, MOST_PLACES),
    };
  }
}

/** What the working tree at `root` does against its base. */
export async function analyzeChange(root: string, options: ChangeOptions = {}): Promise<ChangeReport> {
  const base = await changeBase(root, options.base);
  const headCommit = await gitLine(root, ['rev-parse', 'HEAD']).catch(() => null);
  const uncommitted = await uncommittedFiles(root, headCommit);

  options.onStage?.('head', 'Analyzing the working tree');
  const head = await analyzeSide(root, options.analyze);
  // Nothing changed: the base is the head
  const same = headCommit === base.commit && uncommitted.length === 0;
  const baseSide: SideAnalysis = same ? head : await commitAnalysis(root, base.commit, options);
  const compared = compareChange(baseSide, head, options.analyze?.gate ?? head.gate);
  await addDetail(root, base.commit, { commit: headCommit, uncommitted }, compared.introduced, head);
  return { base, head: { commit: headCommit, uncommitted }, ...compared, summary: describeChange(compared) };
}

/** Where a finding is, in a few places: `file:line`, the rest counted. */
function placesText(c: FindingChange, shown = 3): string {
  const { names, more } = placeNames(c.locations.map((l) => ({ file: l.file, start_line: l.line })), shown);
  return `${names.join(', ')}${more > 0 ? ` and ${plural(more, 'more place')}` : ''}`;
}

/** One finding as a change moved it, in a line. */
export function changeLine(c: FindingChange): string {
  const counts = movedText(c);
  return `${c.severity} · ${c.title}${counts ? ` (${counts})` : ''} · \`${c.rule}\` · ${placesText(c)}`;
}

/**
 * How many of a finding's places a change moved, when that is not simply that it is new or gone: `1 → 2`, or
 * `0 → 1 of its 3 places` for one that has others, less severe.
 */
export function movedText(c: Pick<FindingChange, 'before' | 'after' | 'among'>): string {
  if (c.among !== undefined) return `${c.before} → ${c.after} of its ${plural(c.among, 'place')}`;
  return c.before === 0 || c.after === 0 ? '' : `${c.before} → ${c.after}`;
}
