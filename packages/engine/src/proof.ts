/**
 * Whether a change settles a finding, before anybody makes it: the change is
 * written to a copy of the commit the finding was found at, the copy is
 * analyzed as any change is, and the rule that made the finding is asked
 * again. A fix is proven when that rule no longer finds it, no rule finds
 * anything new, nothing was taken from a rule's sight or excused, and every
 * file it touches still parses.
 *
 * What that does not say is said too: nothing of the project is run here, so
 * whether its tests pass is for whoever makes the change to see.
 */

import { readFile, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { addUnder, plural } from '@recurrsive/core';
import { atCommit } from './at-commit.js';
import { analyzeChange, changeLine, commitAnalysis, type ChangeOptions, type ChangeReport } from './change.js';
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
  /** The change, as `git diff` writes it: what `git apply` takes. */
  diff: string;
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

/** Make the edits in `dir`, all of them or none; what they break is returned, a sentence each. */
async function make(dir: string, edits: readonly LineEdit[]): Promise<string[]> {
  const byFile = new Map<string, LineEdit[]>();
  for (const e of edits) addUnder(byFile, e.file, e);
  const tracked = await editable(dir, [...byFile.keys()]);
  const root = await realpath(dir);
  const changed = await Promise.all([...byFile].map(async ([file, its]) => {
    const path = join(dir, file);
    // A link is not followed, nor a path that leaves the copy
    if (!tracked.has(file) || (await realpath(path)) !== join(root, file)) throw new ImpossibleEdit(`${file} is not a file of this commit.`);
    const before = await readFile(path, 'utf8');
    const after = withEdits(before, its);
    return { path, after, broken: whatBreaks(file, before, after) };
  }));
  await Promise.all(changed.map(({ path, after }) => writeFile(path, after, 'utf8')));
  return changed.flatMap(({ broken }) => broken);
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
    ...report.reasons.filter((reason) => reason.includes('did not finish')),
  ];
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
  if (edits.length === 0) return { proven: false, because: ['It changes nothing.'], diff: '', report: null };
  return atCommit(root, commit, async (dir) => {
    let broken: string[];
    try {
      broken = await make(dir, edits);
    } catch (err) {
      if (err instanceof ImpossibleEdit) return { proven: false, because: [err.message], diff: '', report: null };
      throw err;
    }
    const diff = await git(dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--relative', 'HEAD', '--', '.']);
    if (diff === '') return { proven: false, because: ['It changes nothing.'], diff, report: null };
    // Code that does not parse is not worth an analysis: every rule is silent on it
    if (broken.length > 0) return { proven: false, because: broken, diff, report: null };
    const report = await analyzeChange(dir, { base: commit, ...(analyze ? { analyze } : {}), ...(cache ? { cache } : {}) });
    const because = wanting(report, findingId);
    return { proven: because.length === 0, because, diff, report };
  });
}
