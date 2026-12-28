/**
 * Whether a change settles a finding, before anybody makes it: the change is
 * written to a copy of the commit the finding was found at, the copy is
 * analyzed as any change is, and the rule that made the finding is asked
 * again. A fix is proven when that rule no longer finds it, no rule finds
 * anything new, nothing was taken from a rule's sight or excused, every file
 * it touches still parses, and no import is left leading to no file.
 *
 * What that does not say is said too: nothing of the project is run here, so
 * whether its tests pass is for whoever makes the change to see.
 */

import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { addUnder, plural } from '@recurrsive/core';
import { atCommit } from './at-commit.js';
import { analyzeChange, changeLine, commitAnalysis, leadsNowhereLine, type ChangeOptions, type ChangeReport } from './change.js';
import { linesAsShown } from './checkout.js';
import { git } from './git.js';
import { extractInlineSuppressions } from './suppressions.js';
import { parses } from './syntax.js';

/** Whole lines of a file, `from` to `to` (counted from 1, both included), replaced by `text`; `to` before `from` puts it in front of `from`. */
export interface LineEdit {
  file: string;
  from: number;
  to: number;
  text: string;
}

export interface Proof {
  proven: boolean;
  /** Why it is not proven, a sentence each; empty when it is. */
  because: string[];
  /** The change as `git apply` takes it, with whatever credential stands in its lines: for the project's own directory, and never shown, sent or kept. */
  patch: string;
  /** The change to show and to keep: as `git diff` writes it, with every credential in it redacted. */
  diff: string;
  /** Whether `git apply` takes `diff` too: not where something in it was redacted. */
  applies: boolean;
  /** What the change does, as every surface says it; null when it could not be made. */
  report: ChangeReport | null;
}

/** An edit that cannot be made as it was given. */
export class ImpossibleEdit extends Error {}

/** A file's text with the edits of it made, the last lines first, so that no edit moves the lines of another. */
export function withEdits(text: string, edits: readonly LineEdit[]): string {
  const ending = text.includes('\r\n') ? '\r\n' : '\n';
  let lines = text.split(/\r?\n/);
  const inOrder = [...edits].sort((a, b) => b.from - a.from || b.to - a.to);
  let above = Infinity; // the first line the edit after this one takes
  for (const { file, from, to, text: written } of inOrder) {
    if (from < 1 || to < from - 1 || to > lines.length) throw new ImpossibleEdit(`${file} has no lines ${from} to ${to}: it has ${lines.length}.`);
    if (Math.max(to, from) >= above) throw new ImpossibleEdit(`Two edits of ${file} meet at line ${above}: write them as one.`);
    lines = lines.slice(0, from - 1).concat(written === '' ? [] : written.replace(/\r?\n$/, '').split(/\r?\n/), lines.slice(to));
    above = from;
  }
  return lines.join(ending);
}

/** The files a change may be made to: tracked by git at this commit, by the path the analysis gives them. */
async function editable(dir: string, files: readonly string[]): Promise<Set<string>> {
  // git refuses a path that leaves the repository, whatever stands beside it
  const inside = files.filter((f) => !isAbsolute(f) && !f.split(/[\\/]/).includes('..'));
  if (inside.length === 0) return new Set();
  const listed = await git(dir, ['ls-files', '-z', '--', ...inside.map((f) => `:(literal)${f}`)]);
  return new Set(listed.split('\0').filter(Boolean));
}

/** A file that was changed. */
interface Changed {
  file: string;
  before: string;
  after: string;
}

/** Files that say something by being there, whatever is in them: a Python package and its types, and what keeps a directory in git. */
const SAYS_BY_BEING_THERE = /^(?:__init__\.pyi?|py\.typed|\.[^.]*keep|\.nojekyll)$/i;

/** Whether nothing is left of a file: its last line went, and an empty file of its name says nothing. */
export const isGone = (file: string, before: string, after: string): boolean => before.trim() !== '' && after.trim() === '' && !SAYS_BY_BEING_THERE.test(basename(file));

/** Make the edits in `dir`, all of them or none. A file nothing is left of is deleted: an empty one is a thing more to tidy. */
async function make(dir: string, edits: readonly LineEdit[]): Promise<Changed[]> {
  const byFile = new Map<string, LineEdit[]>();
  for (const e of edits) addUnder(byFile, e.file, e);
  const tracked = await editable(dir, [...byFile.keys()]);
  const root = await realpath(dir);
  const changed = await Promise.all([...byFile].map(async ([file, its]) => {
    const path = join(dir, file);
    // A link is not followed, nor a path that leaves the copy
    if (!tracked.has(file) || (await realpath(path)) !== join(root, file)) throw new ImpossibleEdit(`${file} is not a file of this commit.`);
    const before = await readFile(path, 'utf8');
    return { file, before, after: withEdits(before, its) };
  }));
  await Promise.all(changed.map(({ file, before, after }) => (isGone(file, before, after) ? rm(join(dir, file)) : writeFile(join(dir, file), after, 'utf8'))));
  return changed;
}

/**
 * A diff to show and to keep. Its lines are the files' own, so each is given
 * as that file's lines are shown anywhere, by its number in the file it is of:
 * a credential is known by what stands around it, and a stretch of a private
 * key by the header far above. What follows the numbers of a stretch, a line
 * of the file git takes as its heading, is left out.
 */
function asShown(patch: string, changed: readonly Changed[]): Pick<Proof, 'diff' | 'applies'> {
  const lines = new Map(changed.map(({ file, before, after }) => [file, { before: linesAsShown(file, before), after: linesAsShown(file, after) }]));
  let its: { before: string[]; after: string[] } | undefined;
  let at = { before: 0, after: 0 };
  let left = { before: 0, after: 0 };
  let applies = true;
  const shown = patch.split('\n').map((line) => {
    if (left.before > 0 || left.after > 0) {
      const sign = line.slice(0, 1);
      if (sign === '\\') return line; // "\ No newline at end of file"
      const text = (sign === '+' ? its?.after[at.after - 1] : its?.before[at.before - 1]) ?? '[not shown]';
      if (sign !== '+') { at.before++; left.before--; }
      if (sign !== '-') { at.after++; left.after--; }
      if (text === line.slice(1).replace(/\r$/, '')) return line;
      applies = false;
      return `${sign}${text}`;
    }
    const stretch = /^(@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@)/.exec(line);
    if (stretch) {
      at = { before: Number(stretch[2]), after: Number(stretch[4]) };
      left = { before: Number(stretch[3] ?? 1), after: Number(stretch[5] ?? 1) };
      return stretch[1]!;
    }
    // Of the two names git gives, the last: a file that goes has only the one before
    const named = /^(?:--- a|\+\+\+ b)\/(.*?)\t?$/.exec(line)?.[1];
    if (named !== undefined) its = lines.get(named);
    return line;
  });
  return { diff: shown.join('\n'), applies };
}

/** What a file's change takes from the rules' sight, a sentence each: code that no longer parses, a finding that is excused. */
function whatBreaks(file: string, before: string, after: string): string[] {
  const suppressed = (text: string): number => extractInlineSuppressions(file, text).suppressions.length;
  return [
    ...(parses(file, before) !== false && parses(file, after) === false ? [`${file} no longer parses.`] : []),
    ...(suppressed(after) > suppressed(before) ? [`${file} suppresses the finding: that is a decision, and no fix.`] : []),
  ];
}

/** Why a change that was analyzed does not settle a finding. */
function wanting(report: ChangeReport, findingId: string): string[] {
  const settled = report.fixed.some((c) => c.id === findingId && c.after === 0);
  const left = [...report.fixed, ...report.introduced].find((c) => c.id === findingId);
  const unseen = report.noLongerAssessed.some((c) => c.id === findingId);
  return [
    ...(settled ? [] : [unseen ? 'The rule can no longer judge the file it was found in, so it is not known to be fixed.' : `The rule still finds it${left ? `: ${changeLine(left)}` : ''}.`]),
    ...(report.introduced.length > 0 ? [`It introduces ${plural(report.introduced.length, 'finding')}: ${report.introduced.slice(0, 5).map(changeLine).join('; ')}.`] : []),
    ...(report.suppressed.length > 0 ? ['It suppresses a finding: that is a decision, and no fix.'] : []),
    ...[leadsNowhereLine(report)].filter(Boolean),
    ...report.reasons.filter((reason) => reason.includes('did not finish')),
  ];
}

/** The lines a change is written against, of each file it touches: those it takes and those around them, by their numbers before it. */
function linesTaken(diff: string): Map<string, Array<readonly [from: number, to: number]>> {
  const taken = new Map<string, Array<readonly [number, number]>>();
  let file = '';
  let left = { before: 0, after: 0 };
  for (const line of diff.split('\n')) {
    if (left.before > 0 || left.after > 0) {
      if (line.startsWith('\\')) continue;
      if (!line.startsWith('+')) left.before--;
      if (!line.startsWith('-')) left.after--;
      continue;
    }
    file = /^--- a\/(.*?)\t?$/.exec(line)?.[1] ?? file;
    const stretch = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
    if (!stretch) continue;
    left = { before: Number(stretch[2] ?? 1), after: Number(stretch[3] ?? 1) };
    addUnder(taken, file, [Number(stretch[1]), Number(stretch[1]) + left.before - 1] as const);
  }
  return taken;
}

/** The files in which two changes to one commit are written against the same lines: once one is made, the other no longer goes in. */
export function whereTheyMeet(one: string, other: string): string[] {
  const theirs = linesTaken(other);
  return [...linesTaken(one)].filter(([file, its]) => its.some(([a, b]) => theirs.get(file)?.some(([c, d]) => a <= d && c <= b))).map(([file]) => file);
}

/** A finding of a project as it was at a commit, and how the project is analyzed. */
export interface AtCommit extends Pick<ChangeOptions, 'analyze' | 'cache'> {
  commit: string;
  findingId: string;
}

/**
 * Whether the finding is there at its commit, read as a proof reads it: with
 * neither the history nor the advisories, and nothing that was not committed.
 * One that is not cannot be shown to go. Asked before a fix is written, and
 * the analysis it takes is the one every proof is made against.
 */
export async function isFoundAt(root: string, { commit, findingId, analyze, cache }: AtCommit): Promise<boolean> {
  const { findings } = await commitAnalysis(root, commit, { ...(analyze ? { analyze } : {}), ...(cache ? { cache } : {}) });
  return findings.some((f) => f.id === findingId);
}

/** Whether these edits settle a finding of the project at `root`, as it was at `commit`. */
export async function proveFix(root: string, { commit, findingId, edits, analyze, cache }: AtCommit & { edits: readonly LineEdit[] }): Promise<Proof> {
  const none = (why: string): Proof => ({ proven: false, because: [why], patch: '', diff: '', applies: false, report: null });
  if (edits.length === 0) return none('It changes nothing.');
  return atCommit(root, commit, async (dir) => {
    let changed: Changed[];
    try {
      changed = await make(dir, edits);
    } catch (err) {
      if (err instanceof ImpossibleEdit) return none(err.message);
      throw err;
    }
    const patch = await git(dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--relative', 'HEAD', '--', '.']);
    if (patch === '') return none('It changes nothing.');
    const change = { patch, ...asShown(patch, changed) };
    const broken = changed.flatMap(({ file, before, after }) => whatBreaks(file, before, after));
    // Code that does not parse is not worth an analysis: every rule is silent on it
    if (broken.length > 0) return { proven: false, because: broken, ...change, report: null };
    const report = await analyzeChange(dir, { base: commit, ...(analyze ? { analyze } : {}), ...(cache ? { cache } : {}) });
    const because = wanting(report, findingId);
    return { proven: because.length === 0, because, ...change, report };
  });
}
