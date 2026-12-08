/**
 * What a repository's git history says about its files: how often each
 * changed, by how many people, and which files change together.
 *
 * Change frequency combined with complexity finds hotspots (Tornhill, "Your
 * Code as a Crime Scene", 2015); files that change in the same commits are
 * coupled whether or not one imports the other (Gall, Hajek and Jazayeri,
 * 1998; Zimmermann et al., 2005). The measures follow those sources and the
 * defaults code-maat documents; nothing is taken from code-maat's code.
 *
 * One `git log` over a window that ends at HEAD and starts a fixed span
 * before HEAD's own commit time, so the same commit always gives the same
 * history. Merges are left out (their changes are their parents'), exact
 * renames are followed (a moved file keeps its history), and the boundary
 * commits of a shallow clone are skipped (git lists every file in them as
 * added). Authors are counted, never kept.
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { HISTORY_DEFAULTS } from '@recurrsive/core';
import type { ChangeCoupling, FileHistory, HistoryFact } from '@recurrsive/core';

const exec = promisify(execFile);

export interface HistoryOptions {
  /** The window's span before HEAD, in days (HISTORY_DEFAULTS.days). */
  days?: number;
  /** At most this many commits are read (HISTORY_DEFAULTS.maxCommits). */
  maxCommits?: number;
}

const { maxChangeset: MAX_CHANGESET, minRevisions: MIN_REVISIONS, minShared: MIN_SHARED, minDegree: MIN_DEGREE } = HISTORY_DEFAULTS;
/** At most this many pairs are kept, strongest first. */
const MAX_PAIRS = 500;

interface Commit {
  time: number;
  author: string;
  changes: Array<{ status: string; path: string; from?: string }>;
}

const git = async (root: string, args: string[]): Promise<string> =>
  (await exec('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { maxBuffer: 256 * 1024 * 1024 })).stdout;

/** Parse `git log --format=%x1e%H%x1f%ct%x1f%aE --name-status`. */
export function parseLog(text: string, skip: ReadonlySet<string> = new Set()): Commit[] {
  const commits: Commit[] = [];
  for (const block of text.split('\x1e')) {
    if (!block.trim()) continue;
    const [header = '', ...lines] = block.split('\n');
    const [hash = '', time = '0', author = ''] = header.split('\x1f');
    if (skip.has(hash)) continue;
    const changes: Commit['changes'] = [];
    for (const line of lines) {
      if (!line) continue;
      const [status = '', first = '', second] = line.split('\t');
      if (!first) continue;
      if (/^[RC]/.test(status) && second) changes.push({ status: status[0]!, path: second, from: first });
      else changes.push({ status: status[0]!, path: first });
    }
    commits.push({ time: Number(time), author: author.toLowerCase(), changes });
  }
  return commits;
}

/**
 * The history of the files in `present` (the tree now), from commits newest
 * first. A rename carries a file's older commits to its current name.
 */
export function historyOf(commits: readonly Commit[], present: ReadonlySet<string>): { files: Record<string, FileHistory>; coupling: ChangeCoupling[]; authors: number } {
  const current = new Map<string, string>(); // a name in older commits → the name it has now
  const nameNow = (p: string): string => current.get(p) ?? p;
  const perFile = new Map<string, { commits: number; authors: Map<string, number>; last: number; added?: number }>();
  const together = new Map<string, number>();
  const authors = new Set<string>();
  for (const commit of commits) { // newest first
    authors.add(commit.author);
    const touched = new Set<string>();
    for (const change of commit.changes) {
      const now = nameNow(change.path);
      if (change.from) current.set(change.from, now); // older commits name it `from`
      if (change.status === 'D' || !present.has(now)) continue;
      touched.add(now);
      const f = perFile.get(now) ?? { commits: 0, authors: new Map<string, number>(), last: commit.time };
      if (change.status === 'A') f.added = commit.time;
      perFile.set(now, f);
    }
    for (const path of touched) {
      const f = perFile.get(path)!;
      f.commits++;
      f.authors.set(commit.author, (f.authors.get(commit.author) ?? 0) + 1);
    }
    if (touched.size >= 2 && touched.size <= MAX_CHANGESET) {
      const list = [...touched].sort();
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const key = `${list[i]}\0${list[j]}`;
          together.set(key, (together.get(key) ?? 0) + 1);
        }
      }
    }
  }
  const files: Record<string, FileHistory> = {};
  for (const [path, f] of [...perFile.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    files[path] = {
      commits: f.commits,
      authors: f.authors.size,
      mainAuthorShare: Math.round((Math.max(...f.authors.values()) / f.commits) * 100) / 100,
      lastChanged: new Date(f.last * 1000).toISOString(),
      ...(f.added !== undefined ? { added: new Date(f.added * 1000).toISOString() } : {}),
    };
  }
  const coupling: ChangeCoupling[] = [];
  for (const [key, shared] of together) {
    if (shared < MIN_SHARED) continue;
    const [a = '', b = ''] = key.split('\0');
    const ca = files[a]?.commits ?? 0;
    const cb = files[b]?.commits ?? 0;
    if (ca < MIN_REVISIONS || cb < MIN_REVISIONS) continue;
    const degree = Math.round((shared / ((ca + cb) / 2)) * 100) / 100;
    if (degree >= MIN_DEGREE) coupling.push({ a, b, together: shared, degree });
  }
  coupling.sort((x, y) => y.together - x.together || y.degree - x.degree || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
  return { files, coupling: coupling.slice(0, MAX_PAIRS), authors: authors.size };
}

/** The history of the repository at `root`, or undefined when it is not a git repository or has no commits. */
export async function readHistory(root: string, present: ReadonlySet<string>, options: HistoryOptions = {}): Promise<HistoryFact | undefined> {
  const days = options.days ?? HISTORY_DEFAULTS.days;
  const maxCommits = options.maxCommits ?? HISTORY_DEFAULTS.maxCommits;
  let headTime: number;
  try {
    headTime = Number((await git(root, ['log', '-1', '--format=%ct', 'HEAD'])).trim());
  } catch {
    return undefined; // not a git repository, or no commits
  }
  if (!Number.isFinite(headTime) || headTime <= 0) return undefined;
  const since = headTime - days * 86_400;

  // A shallow clone's boundary commits list every file as added: they are not changes
  let boundary = new Set<string>();
  try {
    if ((await git(root, ['rev-parse', '--is-shallow-repository'])).trim() === 'true') {
      const file = (await git(root, ['rev-parse', '--git-path', 'shallow'])).trim();
      boundary = new Set((await readFile(file.startsWith('/') ? file : `${root}/${file}`, 'utf8')).split('\n').filter(Boolean));
    }
  } catch {
    // no shallow file: a complete clone
  }

  const log = await git(root, [
    // Exact renames only (`git mv`): finding an edited rename needs every file's content, which a blobless
    // clone would fetch one by one; an exact one is found from the object ids alone
    'log', '--no-merges', '-M100%', `--max-count=${maxCommits}`, `--since=${since}`,
    // The analysed directory's own history, its paths as the analysis names them: a package of a larger
    // repository reads the commits that touched it, never the whole repository's
    '--format=%x1e%H%x1f%ct%x1f%aE', '--name-status', '--relative', 'HEAD', '--', '.',
  ]);
  const commits = parseLog(log, boundary);
  const untracked = (await git(root, ['ls-files', '-z', '--others', '--exclude-standard'])).split('\0').filter((p) => p && present.has(p)).sort();
  const reachedCap = log.split('\x1e').filter((b) => b.trim()).length >= maxCommits;
  const oldest = commits.length > 0 ? commits[commits.length - 1]!.time : headTime;
  const { files, coupling, authors } = historyOf(commits, present);
  return {
    window: {
      since: new Date(since * 1000).toISOString(),
      until: new Date(headTime * 1000).toISOString(),
      first: new Date((commits.length > 0 && (reachedCap || boundary.size > 0) ? oldest : since) * 1000).toISOString(),
      commits: commits.length,
      // The clone stops inside the window, or the cap cut it short
      truncated: reachedCap || (boundary.size > 0 && oldest > since),
    },
    authors,
    files,
    uncommitted: untracked,
    coupling,
  };
}
