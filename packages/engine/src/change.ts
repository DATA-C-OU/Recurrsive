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
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VERSION, appendAll, placeNames, plural, type Finding, type GateRulesInForce, type Severity, inTextOrder } from '@recurrsive/core';
import { allRules } from '@recurrsive/analyzers';
import { describeGateRules, gateLevelOf } from './gate.js';
import { git } from './git.js';
import { analyzeProject, type AnalyzeOptions } from './pipeline.js';
import type { SuppressedLocation } from './suppressions.js';

/** The one line git answers with. */
const gitLine = async (root: string, args: readonly string[]): Promise<string> => (await git(root, args)).trim();

/** One finding as a change moves it: its occurrences at the base and at the head. */
export interface FindingChange {
  /** The finding's stable ID (its rule and key): the same finding across commits. */
  id: string;
  rule: string;
  title: string;
  severity: Severity;
  category: Finding['category'];
  before: number;
  after: number;
  /** Where it is at the head; for one the change removed, where it was at the base. */
  locations: Array<{ file: string; line?: number }>;
  /** For an introduced finding: whether the gate's rules fail or warn on it. */
  gate?: 'fail' | 'warn';
}

/** What an analysis of one side needs to keep, for the comparison and for a later run (a base is analyzed once). */
export interface SideAnalysis {
  findings: Finding[];
  suppressions: SuppressedLocation[];
  /** Files each rule ran over but could not judge, by rule. */
  notAssessed: Record<string, string[]>;
  /** Analyzers that did not finish: what they would have found is unknown. */
  failed: string[];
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

/** Rules whose findings depend on the history rather than the code. */
export function historyRules(): string[] {
  return allRules().filter((r) => (r.needs ?? []).some((n) => n.startsWith('git.history'))).map((r) => r.id).sort();
}

const occurrencesOf = (f: Finding): number => (typeof f.metadata?.['occurrences'] === 'number' ? f.metadata['occurrences'] : f.locations.length);
const ruleOfFinding = (f: Finding): string => (typeof f.metadata?.['rule_id'] === 'string' ? f.metadata['rule_id'] : f.analyzer_id);
const placesOf = (f: Finding): FindingChange['locations'] =>
  f.locations.slice(0, 20).map((l) => ({ file: l.file, ...(l.start_line !== undefined ? { line: l.start_line } : {}) }));

function changeOf(f: Finding, before: number, after: number): FindingChange {
  return { id: f.id, rule: ruleOfFinding(f), title: f.title, severity: f.severity, category: f.category, before, after, locations: placesOf(f) };
}

/** Suppressions applied, by rule and file: a change that adds one there took a finding out by a decision. */
function suppressionCounts(applied: readonly SuppressedLocation[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const a of applied) counts.set(`${a.rule_id}\0${a.file}`, (counts.get(`${a.rule_id}\0${a.file}`) ?? 0) + 1);
  return counts;
}

/**
 * Compare the two sides of a change: what it introduces (a finding the base
 * did not have, or more occurrences of one), what it fixes (one gone, or
 * fewer occurrences) and what it suppresses (fewer, where it wrote a
 * suppression), and judge what it introduces by the gate's thresholds.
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
    const before = atBase.has(f.id) ? occurrencesOf(atBase.get(f.id)!) : 0;
    const after = occurrencesOf(f);
    if (after <= before) continue;
    if (unjudgedAtBase(f)) {
      newlyAssessed.push(changeOf(f, before, after));
      continue;
    }
    const judgedLevel = gateLevelOf(gate.rules, { rule: ruleOfFinding(f), category: f.category, severity: f.severity });
    introduced.push({ ...changeOf(f, before, after), ...(judgedLevel ? { gate: judgedLevel.level } : {}) });
  }
  const fixed: FindingChange[] = [];
  const suppressed: FindingChange[] = [];
  const noLongerAssessed: FindingChange[] = [];
  for (const f of atBase.values()) {
    const before = occurrencesOf(f);
    const now = atHead.get(f.id);
    const after = now ? occurrencesOf(now) : 0;
    if (after >= before) continue;
    const bucket = newlySuppressed(f) ? suppressed : unjudgedAtHead(f) ? noLongerAssessed : fixed;
    bucket.push(changeOf(now ?? f, before, after));
  }
  const bySeverity = (a: FindingChange, b: FindingChange): number => severityRank(a.severity) - severityRank(b.severity) || inTextOrder(a.rule, b.rule) || inTextOrder(a.id, b.id);
  for (const list of [introduced, fixed, suppressed, noLongerAssessed, newlyAssessed]) list.sort(bySeverity);

  const reasons: string[] = [];
  const failing = introduced.filter((c) => c.gate === 'fail');
  if (failing.length > 0) reasons.push(`It introduces ${plural(failing.length, 'finding')} the gate fails on.`);
  const unfinished = [...new Set([...base.failed, ...head.failed])].sort();
  if (unfinished.length > 0) {
    reasons.push(`${plural(unfinished.length, 'analyzer')} did not finish (${unfinished.join(', ')}): what ${unfinished.length === 1 ? 'it' : 'they'} would have found is unknown, so the change cannot pass.`);
  }
  return {
    introduced, fixed, suppressed, noLongerAssessed, newlyAssessed,
    notJudged: { rules: [...skip].sort(), reason: NOT_JUDGED_REASON },
    verdict: reasons.length > 0 ? 'fail' : 'pass',
    reasons,
    rules: describeGateRules(gate),
  };
}

const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const severityRank = (s: Severity): number => SEVERITIES.indexOf(s);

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

/** The key a base analysis is kept under: the commit, and the rules that analyzed it (another build of the rules analyzes again). */
function cacheKey(commit: string, options: ChangeOptions['analyze']): string {
  const rules = allRules().map((r) => [r.id, r.severity, r.precision, r.basis]);
  const selection = { analyzers: options?.analyzerIds ?? null, disabled: [...(options?.disabledRules ?? [])].sort() };
  return createHash('sha256').update(JSON.stringify({ commit, version: VERSION, rules, selection })).digest('hex').slice(0, 32);
}

async function analyzeSide(dir: string, options: ChangeOptions['analyze']): Promise<SideAnalysis & { gate: GateRulesInForce }> {
  const run = await analyzeProject(dir, { ...options, gitHistory: false, vulnerabilities: false });
  const notAssessed = Object.fromEntries((run.coverage.notAssessed ?? []).map((n) => [n.ruleId, n.files]));
  return { findings: run.findings, suppressions: run.suppressions.applied, notAssessed, failed: run.analyzers.failed.map((f) => f.id), gate: run.gate };
}

/** Analyze a commit of the repository at `root` in a temporary worktree, removed afterwards whatever happens. */
async function analyzeCommit(root: string, commit: string, options: ChangeOptions['analyze']): Promise<SideAnalysis> {
  const top = await gitLine(root, ['rev-parse', '--show-toplevel']);
  const prefix = await gitLine(root, ['rev-parse', '--show-prefix']);
  const holder = await mkdtemp(join(tmpdir(), 'recurrsive-base-'));
  const tree = join(holder, 'tree');
  try {
    await git(top, ['worktree', 'add', '--detach', '--quiet', tree, commit]);
    const { findings, suppressions, notAssessed, failed } = await analyzeSide(join(tree, prefix), options);
    return { findings, suppressions, notAssessed, failed };
  } finally {
    await git(top, ['worktree', 'remove', '--force', tree]).catch(() => undefined);
    await rm(holder, { recursive: true, force: true });
    await git(top, ['worktree', 'prune']).catch(() => undefined);
  }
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
  return `${head.commit.slice(0, 10)} with ${plural(files.length, 'uncommitted file')} (${named}${more > 0 ? ` and ${more} more` : ''})`;
}

/** What the working tree at `root` does against its base. */
export async function analyzeChange(root: string, options: ChangeOptions = {}): Promise<ChangeReport> {
  const base = await changeBase(root, options.base);
  const headCommit = await gitLine(root, ['rev-parse', 'HEAD']).catch(() => null);
  const uncommitted = await uncommittedFiles(root, headCommit);

  options.onStage?.('head', 'Analyzing the working tree');
  const head = await analyzeSide(root, options.analyze);
  let baseSide: SideAnalysis;
  if (headCommit === base.commit && uncommitted.length === 0) {
    baseSide = head; // nothing changed: the base is the head
  } else {
    const key = cacheKey(base.commit, options.analyze);
    const kept = await options.cache?.read(key);
    if (kept) {
      baseSide = kept;
    } else {
      options.onStage?.('base', `Analyzing the base, ${base.commit.slice(0, 10)}`);
      baseSide = await analyzeCommit(root, base.commit, options.analyze);
      await options.cache?.write(key, baseSide);
    }
  }
  const compared = compareChange(baseSide, head, options.analyze?.gate ?? head.gate);
  return { base, head: { commit: headCommit, uncommitted }, ...compared, summary: describeChange(compared) };
}

/** Where a finding is, in a few places: `file:line`, the rest counted. */
function placesText(c: FindingChange, shown = 3): string {
  const { names, more } = placeNames(c.locations.map((l) => ({ file: l.file, start_line: l.line })), shown);
  return `${names.join(', ')}${more > 0 ? ` and ${plural(more, 'more place')}` : ''}`;
}

/** One finding as a change moved it, in a line. */
export function changeLine(c: FindingChange): string {
  const counts = c.before === 0 || c.after === 0 ? '' : ` (${c.before} → ${c.after})`;
  return `${c.severity} · ${c.title}${counts} · \`${c.rule}\` · ${placesText(c)}`;
}

/** What a change does, in Markdown: for a pull request, a job summary or an agent, the same on every surface. */
export function changeMarkdown(report: ChangeReport): string {
  const head = headDescription(report.head);
  const lines = [
    '## What this change does',
    '',
    `${report.verdict === 'pass' ? '✅' : '❌'} ${report.summary}`,
    '',
    `Judged against ${report.base.ref} (${report.base.commit.slice(0, 10)}), at ${head}. ${report.rules}`,
  ];
  const section = (title: string, list: readonly FindingChange[], line: (c: FindingChange) => string): void => {
    if (list.length === 0) return;
    lines.push('', `### ${title} (${list.length})`, '');
    appendAll(lines, list.map((c) => `- ${line(c)}`));
  };
  const gateMark = (c: FindingChange): string => (c.gate === 'fail' ? '**fails the gate** · ' : c.gate === 'warn' ? 'warns · ' : '');
  section('Introduced', report.introduced, (c) => `${gateMark(c)}${changeLine(c)}`);
  section('Fixed', report.fixed, changeLine);
  section('Suppressed in the code (a decision, not a fix)', report.suppressed, changeLine);
  section('No longer judged (the rule cannot see them at the head; not counted as fixed)', report.noLongerAssessed, changeLine);
  section('Judged now (the rule could not see them at the base; not counted as introduced)', report.newlyAssessed, changeLine);
  if (report.notJudged.rules.length > 0) {
    lines.push('', notJudgedLine(report));
  }
  return `${lines.join('\n')}\n`;
}
