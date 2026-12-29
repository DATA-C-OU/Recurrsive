/**
 * The credentials that commits took out of the code. Whoever took one out
 * and did not replace it is still exposed: the history holds it, and a clone
 * has the history. Nothing of the code as it stands says so.
 *
 * Git names both versions of every file a commit changed without their
 * contents, so what is worth reading is known before anything is read: by the
 * path alone tests, documents, copied and generated files are left out. Of a
 * change, what the old version has and the new one has not is what it took
 * out; a large file is the same from both ends to where it was changed, and
 * only what is between is looked at. On a project of 18,721 files whose last
 * 3,000 commits made 11,507 such changes, that is 4.7 GB of versions and 13 s
 * (git's own patches of them took 20 times as long).
 *
 * A history never changes: what was read up to a commit is kept (which
 * changes held a credential, never the credential), and the next analysis
 * reads the commits since. A clone made without older versions fetches those
 * it is told of ({@link versionsTakenOut}); an analysis asks no remote for
 * anything, and where they are not there it says so.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { HISTORY_DEFAULTS, LOCKFILES_AND_SUMS, type CredentialTakenOut, type FileRole } from '@recurrsive/core';
import { takenOutVersion } from './code-version.js';
import { credentialsIn, type FoundCredential } from './extract/secrets.js';
import { git, objectsNamed } from './git.js';
import { shownSubject } from './history.js';
import { isBinaryName, languageOf, roleOf } from './inventory.js';
import { versionsNotHeld } from './repairs.js';

/** What a file has to be for what was in it to count: the present rule's roles, and a file with no code in it (a key, a `.netrc`). */
const COUNTS: ReadonlySet<FileRole> = new Set(['source', 'config', 'script', 'build', 'migration', 'asset']);
/** Larger versions are data. */
const MAX_BYTES = 1_000_000;
/** How much of a version is looked at for a byte no text has. */
const HEAD_BYTES = 8_000;
/** Bytes compared at a time from each end. */
const STEP = 4_096;
/** Lines kept on each side of one that was taken out: a name and its value can stand on two. */
const NEAR = 2;

/** A change of a file by a commit: the version it replaced, and the one it left (none where it deleted the file). */
interface Change {
  commit: string;
  time: number;
  subject: string;
  /** How many files the commit changed. */
  files: number;
  path: string;
  role: FileRole;
  before: string;
  after: string | null;
}

/** What is kept of a reading: which code made it, up to which commit, and the changes that held a credential, by commit and path. */
interface Kept {
  made: string;
  head: string;
  held: Array<[commit: string, path: string]>;
}

const NONE = /^0+$/;

/** The changes of the last commits that are worth reading, newest first, and HEAD. */
async function changesOf(root: string, maxCommits: number): Promise<{ head: string; changes: Change[] } | undefined> {
  let head: string;
  try {
    head = (await git(root, ['rev-parse', 'HEAD'])).trim();
  } catch {
    return undefined; // no repository, or no commit yet
  }
  const roles = new Map<string, FileRole>();
  const roleAt = (path: string): FileRole => roles.get(path) ?? (roles.set(path, roleOf(path, languageOf(path))), roles.get(path)!);
  const log = await git(root, ['log', '--raw', '-z', '--no-abbrev', '--no-renames', '--no-merges', '--relative', `--max-count=${maxCommits}`, '--format=%x1e%H%x1f%ct%x1f%s%x1f', 'HEAD', '--', '.']);
  const changes: Change[] = [];
  for (const block of log.split('\x1e').slice(1)) {
    const [commit = '', time = '', subject = '', raw = ''] = block.split('\x1f');
    const parts = raw.split('\0');
    const its: Change[] = [];
    let files = 0;
    for (let i = 0; i < parts.length; i++) {
      // ":100644 100644 <before> <after> M", then its path. A submodule's (mode 160000) names a commit of another repository
      const [, mode = '', before = '', after = ''] = /^\n?:(\d+) \d+ (\w+) (\w+) \w+$/.exec(parts[i]!) ?? [];
      if (!mode) continue;
      const path = parts[++i] ?? '';
      files++;
      if (!/^1[02]0/.test(mode) || NONE.test(before) || isBinaryName(path) || LOCKFILES_AND_SUMS.test(path) || !COUNTS.has(roleAt(path))) continue;
      its.push({ commit, time: Number(time), subject, files: 0, path, role: roleAt(path), before, after: NONE.test(after) ? null : after });
    }
    for (const change of its) changes.push({ ...change, files });
  }
  return { head, changes };
}

/** What an earlier reading kept, when this code made it. */
async function keptIn(file: string | undefined): Promise<Kept | undefined> {
  if (file === undefined) return undefined;
  try {
    const kept = JSON.parse(await readFile(file, 'utf8')) as Partial<Kept>;
    return kept.made === takenOutVersion() && typeof kept.head === 'string' && Array.isArray(kept.held) ? { made: kept.made, head: kept.head, held: kept.held } : undefined;
  } catch {
    return undefined; // none yet, or not one that can be read
  }
}

/** Of these changes, those that are still to be read: the ones since what was kept, and the ones that held a credential then. */
async function toRead(root: string, changes: Change[], kept: Kept | undefined, maxCommits: number): Promise<Change[]> {
  if (!kept) return changes;
  let since: Set<string>;
  try {
    // A history that was written anew does not have the commit, or no longer leads to it: then nearly all of it is new
    since = new Set((await git(root, ['rev-list', '--no-merges', `--max-count=${maxCommits}`, 'HEAD', `^${kept.head}`])).split('\n'));
  } catch {
    return changes;
  }
  const held = new Set(kept.held.map((change) => change.join('\n')));
  return changes.filter((c) => since.has(c.commit) || held.has(`${c.commit}\n${c.path}`));
}

/** The versions two changes name, each once. */
const versionsOf = (changes: readonly Change[]): string[] => [...new Set(changes.flatMap((c) => (c.after === null ? [c.before] : [c.before, c.after])))];

/** Where two versions of a file begin to differ and where they cease to, from either end of `before`: whole steps only. */
function between(before: Buffer, after: Buffer): [from: number, to: number] {
  const least = Math.min(before.length, after.length);
  let from = 0;
  while (from + STEP <= least && before.compare(after, from, from + STEP, from, from + STEP) === 0) from += STEP;
  let end = 0;
  while (end + STEP <= least - from && before.compare(after, after.length - end - STEP, after.length - end, before.length - end - STEP, before.length - end) === 0) end += STEP;
  return [from, before.length - end];
}

const LINE_END = 0x0a;

/** The credentials that stand in lines the old version of a file has and the new one has not, each where it stood. */
export function takenOutOf(path: string, before: Buffer, after: Buffer): FoundCredential[] {
  if (before.length > MAX_BYTES || before.subarray(0, HEAD_BYTES).includes(0)) return [];
  const [differs, same] = between(before, after);
  // Whole lines, and a few more than differ: one can begin before the first step that differs, and be named in the line above
  let start = differs;
  for (let lines = 0; start > 0 && lines <= NEAR; lines++) start = before.lastIndexOf(LINE_END, start - 1) + 1 > 0 ? before.lastIndexOf(LINE_END, start - 1) : 0;
  if (start > 0) start += 1;
  let stop = same;
  for (let lines = 0; stop < before.length && lines <= NEAR; lines++) stop = before.indexOf(LINE_END, stop) < 0 ? before.length : before.indexOf(LINE_END, stop) + 1;
  const lines = before.toString('utf8', start, stop).split('\n');
  const now = new Set(after.toString('utf8', start === 0 ? 0 : start, Math.max(start, after.length - (before.length - stop))).split('\n'));
  const gone = lines.map((line) => line.trim() !== '' && !now.has(line));
  if (!gone.includes(true)) return [];
  const near = lines.map((line, i) => (gone.slice(Math.max(0, i - NEAR), i + NEAR + 1).includes(true) ? line : ''));
  let above: number | undefined;
  return credentialsIn(path, near.join('\n')).filter(({ fact }) => gone[fact.loc.line - 1]).map(({ fact, value }) => {
    above ??= start === 0 ? 0 : before.toString('latin1', 0, start).split('\n').length - 1;
    return { value, fact: { ...fact, loc: { ...fact.loc, line: fact.loc.line + above } } };
  });
}

/** The changes in the order their versions are read: a file at a time, so that what one change left is mostly what the one after it replaced. */
function fileByFile(changes: readonly Change[]): Change[] {
  const byPath = new Map<string, Change[]>();
  for (const change of changes) (byPath.get(change.path) ?? byPath.set(change.path, []).get(change.path)!).push(change);
  return [...byPath.values()].flat();
}

/** The versions of these changes, two held at a time and none read twice in a row. */
class Versions {
  private held: Array<{ id: string; content: Buffer }> = [];
  private readonly contents: AsyncGenerator<Buffer | null>;

  constructor(root: string, changes: readonly Change[]) {
    const asked: string[] = [];
    let held: string[] = [];
    for (const c of changes) for (const id of [c.after, c.before]) {
      if (id === null || held.includes(id)) continue;
      asked.push(id);
      held = [...held.slice(-1), id];
    }
    this.contents = objectsNamed(root, asked);
  }

  async at(id: string | null): Promise<Buffer> {
    if (id === null) return Buffer.alloc(0);
    const known = this.held.find((version) => version.id === id);
    if (known) return known.content;
    const next = await this.contents.next();
    const content = next.done || next.value === null ? Buffer.alloc(0) : Buffer.from(next.value);
    this.held = [...this.held.slice(-1), { id, content }];
    return content;
  }
}

/** How a history is read for the credentials taken out of it. */
export interface TakenOutOptions {
  maxCommits?: number;
  /** Where what was read is kept for the next analysis; left out, the whole history is read each time. */
  keptFile?: string;
}

/**
 * The credentials the last commits took out of the code and that stand
 * nowhere in it, newest first, each once; undefined where the clone does not
 * hold the versions to find them in.
 *
 * @param stands - Whether a value is in the code as it is now: then it was moved, and is the present rule's to judge.
 */
export async function credentialsTakenOut(root: string, stands: (value: string) => boolean, options: TakenOutOptions = {}): Promise<CredentialTakenOut[] | undefined> {
  const maxCommits = options.maxCommits ?? HISTORY_DEFAULTS.maxCommits;
  const history = await changesOf(root, maxCommits);
  if (!history) return undefined;
  const kept = await keptIn(options.keptFile);
  const changes = await toRead(root, history.changes, kept, maxCommits);
  if ((await versionsNotHeld(root, versionsOf(changes))).length > 0) return undefined;
  const order = fileByFile(changes);
  const versions = new Versions(root, order);
  const found: Array<{ change: Change; its: FoundCredential[] }> = [];
  for (const change of order) {
    const after = await versions.at(change.after);
    const its = takenOutOf(change.path, await versions.at(change.before), after);
    if (its.length > 0) found.push({ change, its });
  }
  if (options.keptFile !== undefined) await keep(options.keptFile, { made: takenOutVersion(), head: history.head, held: found.map(({ change }) => [change.commit, change.path]) });

  // The commit that last took a value out is the one that says since when it is only in the history
  const place = new Map(history.changes.map((c, i) => [c, i]));
  const newest = found.sort((a, b) => place.get(a.change)! - place.get(b.change)!);
  const seen = new Set<string>();
  return newest.flatMap(({ change, its }) => its.flatMap(({ fact, value }): CredentialTakenOut[] => {
    if (seen.has(value)) return [];
    seen.add(value);
    if (stands(value)) return [];
    const { commit, time, subject, files, role } = change;
    return [{ ...fact, role, commit: { id: commit.slice(0, 10), at: new Date(time * 1000).toISOString(), subject: shownSubject(subject), fix: false, files } }];
  }));
}

/** Leaves what was read for the next analysis. That it cannot be written is that analysis's time, and nothing of this one. */
async function keep(file: string, kept: Kept): Promise<void> {
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.${process.pid}.tmp`, JSON.stringify(kept));
    await rename(`${file}.${process.pid}.tmp`, file);
  } catch {
    // a full disk, a directory that is read-only: the whole history is read again
  }
}

/** The versions of files that {@link credentialsTakenOut} would read and this clone does not hold, for whoever can still ask the remote. */
export async function versionsTakenOut(root: string, options: TakenOutOptions = {}): Promise<string[]> {
  const maxCommits = options.maxCommits ?? HISTORY_DEFAULTS.maxCommits;
  const history = await changesOf(root, maxCommits);
  return history ? versionsNotHeld(root, versionsOf(await toRead(root, history.changes, await keptIn(options.keptFile), maxCommits))) : [];
}
