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
 * added). Which commits repaired something is read from their subjects (the
 * keyword classification of Mockus and Votta, 2000). Authors are counted,
 * never kept: what is said of a file's main author is a share and a date.
 * Each commit's id, time and subject are kept, so that a finding made from
 * the history can show the commits it counted; a subject is kept without the
 * credentials and e-mail addresses it may hold.
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { HISTORY_DEFAULTS, redactSecrets, repairsItsFiles, inTextOrder } from '@recurrsive/core';
import type { ChangeCoupling, CommitFact, FileHistory, HistoryFact } from '@recurrsive/core';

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

/** Characters of a subject kept: a subject line is short, and what follows says no more. */
const MAX_SUBJECT_CHARS = 200;
/** Characters of a subject read at all: a first line of any length can be committed, and redaction's work grows with it. */
const MAX_SUBJECT_READ = 1_000;

interface Commit {
  /** The first ten characters of its id. */
  id: string;
  time: number;
  /** The author's email in lower case, or '' for an automated account (a bot or a coding agent is not someone who knows the code). */
  author: string;
  /** Its subject line, as it may be shown: no credential, no e-mail address. */
  subject: string;
  /** Its subject says it repairs something. */
  fix: boolean;
  changes: Array<{ status: string; path: string; from?: string }>;
}

/** A subject as it may be kept and shown: credentials redacted as in code, e-mail addresses left out, cut to a line. */
export function shownSubject(subject: string): string {
  const text = redactSecrets(subject.trim().slice(0, MAX_SUBJECT_READ)).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[address]');
  return text.length > MAX_SUBJECT_CHARS ? `${text.slice(0, MAX_SUBJECT_CHARS - 1)}…` : text;
}

/**
 * Commit types that say what a commit is, and it is not a repair, even when
 * its subject says "fix" (a typo in the docs, a flaky test, a feature that
 * came "with fixes"): the Conventional Commits types other than `fix` and
 * `revert`. The author's own type is taken over the words after it. A
 * prefix that names a part of the code (`net/http: fix panic`) is not a
 * type and decides nothing.
 */
const NOT_CORRECTIVE = /^(feat|feature|perf|docs?|style|chore|test|tests|ci|build|refactor)(\([^)]*\))?!?:/i;
/**
 * A corrective change, by its subject: the keyword classification of Mockus
 * and Votta (2000), as fault-prediction studies use it (Śliwerski, Zimmermann
 * and Zeller 2005; Kim et al. 2007). A conventional `fix:` type, or the words
 * of a repair; never a commit whose type says it is something else (a
 * feature, docs, style, tests, tooling), nor a typo.
 */
const CORRECTIVE = /^(fix|hotfix|revert)(\([^)]*\))?!?:|^revert\b|\b(fix(es|ed|ing)?|bug(s|fix(es)?)?|hotfix(es)?|regression(s)?|defect(s)?|crash(es|ed|ing)?|broken)\b/i;

/** An address nobody reads: `noreply@`, `no-reply@`, `donotreply@`, with or without a tag after it. */
const NO_REPLY = /^(no-?reply|do-?not-?reply)([+._-][^@]*)?@/i;

/**
 * An automated account, by the address and the name it commits with: GitHub's
 * app accounts (`123+dependabot[bot]@users.noreply.github.com`), the addresses
 * update bots commit from, and an address nobody reads (`noreply@…`), which is
 * what coding agents commit from. GitHub's privacy addresses
 * (`123+ana@users.noreply.github.com`) are a person's: there the domain says
 * no-reply, the account does not. Their commits are changes like any other;
 * they are not people who know the code.
 */
export function isAutomated(email: string, name = ''): boolean {
  return /\[bot\]$/i.test(name.trim())
    || /\[bot\]@|(^|[.+_-])bot@|^(renovate|dependabot|github-actions|greenkeeper|snyk-bot|semantic-release-bot)\b/i.test(email)
    || NO_REPLY.test(email);
}

/** Whether a commit subject says the commit repairs something. */
export function isFix(subject: string): boolean {
  // "a disappearance is not a fix" speaks of fixes; it is not one
  const negated = /\b(not|never|no|without)\s+(a\s+|the\s+|any\s+)?(bug\s*)?fix(es)?\b/i.test(subject);
  return !NOT_CORRECTIVE.test(subject) && CORRECTIVE.test(subject) && !negated && !/\btypos?\b/i.test(subject);
}

const git = async (root: string, args: string[]): Promise<string> =>
  (await exec('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { maxBuffer: 256 * 1024 * 1024 })).stdout;

/**
 * Parse `git log --format=%x1e%H%x1f%ct%x1f%aE%x1f%s%x1f%aN --name-status`.
 *
 * An account is one identity under every address it commits from: a name that
 * commits from an automated address is automated from its other addresses too
 * (an agent that commits as `noreply@…` in one place and from a plain address
 * in another is one agent, not an agent and a person).
 */
export function parseLog(text: string, skip: ReadonlySet<string> = new Set()): Commit[] {
  const read: Array<Omit<Commit, 'author'> & { email: string; name: string }> = [];
  for (const block of text.split('\x1e')) {
    if (!block.trim()) continue;
    const [header = '', ...lines] = block.split('\n');
    const [hash = '', time = '0', email = '', subject = '', name = ''] = header.split('\x1f');
    if (skip.has(hash)) continue;
    const changes: Commit['changes'] = [];
    for (const line of lines) {
      if (!line) continue;
      const [status = '', first = '', second] = line.split('\t');
      if (!first) continue;
      if (/^[RC]/.test(status) && second) changes.push({ status: status[0]!, path: second, from: first });
      else changes.push({ status: status[0]!, path: first });
    }
    read.push({ id: hash.slice(0, 10), time: Number(time), email, name: name.trim(), subject: shownSubject(subject), fix: isFix(subject), changes });
  }
  const automatedNames = new Set(read.filter((c) => c.name && isAutomated(c.email, c.name)).map((c) => c.name));
  return read.map(({ email, name, ...commit }) => ({
    ...commit,
    author: isAutomated(email, name) || automatedNames.has(name) ? '' : email.toLowerCase(),
  }));
}

interface FileTally { changes: number[]; fixes: number; authors: Map<string, number>; last: number; added?: number }

/**
 * The commits read once, newest first: what was done to each file that is
 * still in the tree, by whom, and which files changed together. A rename
 * carries a file's older commits to its current name.
 */
class HistoryTally {
  /** A name in older commits → the name it has now. */
  private readonly current = new Map<string, string>();
  readonly perFile = new Map<string, FileTally>();
  /** How often each pair of files changed in one small commit, by `a\0b`. */
  readonly together = new Map<string, number>();
  /** Commits small enough to say which files belong together. */
  readonly small = new Set<number>();
  /** Each author's latest commit: read here, never kept. */
  readonly lastActive = new Map<string, number>();
  readonly commitsBy = new Map<string, number>();
  fixes = 0;

  constructor(private readonly present: ReadonlySet<string>) {}

  add(commit: Commit, index: number): void {
    if (commit.author) {
      if (!this.lastActive.has(commit.author)) this.lastActive.set(commit.author, commit.time);
      this.commitsBy.set(commit.author, (this.commitsBy.get(commit.author) ?? 0) + 1);
    }
    if (commit.fix) this.fixes++;
    const touched = this.touchedBy(commit);
    for (const path of touched) {
      const f = this.perFile.get(path)!;
      f.changes.push(index);
      if (repairsItsFiles({ fix: commit.fix, files: commit.changes.length })) f.fixes++;
      if (commit.author) f.authors.set(commit.author, (f.authors.get(commit.author) ?? 0) + 1);
    }
    if (touched.size >= 2 && touched.size <= MAX_CHANGESET) this.changedTogether(touched, index);
  }

  /** The files of the tree a commit changed, under the names they have now. */
  private touchedBy(commit: Commit): Set<string> {
    const touched = new Set<string>();
    for (const change of commit.changes) {
      const now = this.current.get(change.path) ?? change.path;
      if (change.from) this.current.set(change.from, now); // older commits name it `from`
      if (change.status === 'D' || !this.present.has(now)) continue;
      touched.add(now);
      const f = this.perFile.get(now) ?? { changes: [], fixes: 0, authors: new Map<string, number>(), last: commit.time };
      if (change.status === 'A') f.added = commit.time;
      this.perFile.set(now, f);
    }
    return touched;
  }

  private changedTogether(touched: ReadonlySet<string>, index: number): void {
    this.small.add(index);
    const list = [...touched].sort();
    for (const [i, a] of list.entries()) {
      for (const b of list.slice(i + 1)) {
        const key = `${a}\0${b}`;
        this.together.set(key, (this.together.get(key) ?? 0) + 1);
      }
    }
  }
}

const isoOf = (seconds: number): string => new Date(seconds * 1000).toISOString();

/** Each file's history, in path order. */
function fileHistories(tally: HistoryTally): Record<string, FileHistory> {
  const files: Record<string, FileHistory> = {};
  for (const [path, f] of [...tally.perFile.entries()].sort(([a], [b]) => inTextOrder(a, b))) {
    // The person with the most commits on the file (the earliest name among equals, so the same history gives the same
    // answer), and their share of the commits people made: a bot's commits are changes, never knowledge
    const [mainAuthor = '', mainCommits = 0] = [...f.authors.entries()].sort((a, b) => b[1] - a[1] || inTextOrder(a[0], b[0]))[0] ?? [];
    const byPeople = [...f.authors.values()].reduce((n, c) => n + c, 0);
    files[path] = {
      commits: f.changes.length,
      changes: f.changes,
      authors: f.authors.size,
      automatedCommits: f.changes.length - byPeople,
      mainAuthorShare: byPeople === 0 ? 0 : Math.round((mainCommits / byPeople) * 100) / 100,
      mainAuthorLastActive: isoOf(tally.lastActive.get(mainAuthor) ?? f.last),
      fixes: f.fixes,
      lastChanged: isoOf(f.last),
      ...(f.added !== undefined ? { added: isoOf(f.added) } : {}),
    };
  }
  return files;
}

/** The pairs of files that changed together often enough to say so, the strongest first. */
function changeCouplings(tally: HistoryTally, files: Readonly<Record<string, FileHistory>>): ChangeCoupling[] {
  const coupling: ChangeCoupling[] = [];
  for (const [key, shared] of tally.together) {
    if (shared < MIN_SHARED) continue;
    const [a = '', b = ''] = key.split('\0');
    const ca = files[a]?.commits ?? 0;
    const cb = files[b]?.commits ?? 0;
    if (ca < MIN_REVISIONS || cb < MIN_REVISIONS) continue;
    const degree = Math.round((shared / ((ca + cb) / 2)) * 100) / 100;
    if (degree < MIN_DEGREE) continue;
    const inB = new Set(files[b]!.changes);
    coupling.push({ a, b, together: shared, shared: files[a]!.changes.filter((i) => tally.small.has(i) && inB.has(i)), degree });
  }
  return coupling.sort((x, y) => y.together - x.together || y.degree - x.degree || inTextOrder(x.a, y.a) || inTextOrder(x.b, y.b));
}

/**
 * The history of the files in `present` (the tree now), from commits newest
 * first. A rename carries a file's older commits to its current name.
 */
export function historyOf(commits: readonly Commit[], present: ReadonlySet<string>): Pick<HistoryFact, 'commits' | 'files' | 'coupling' | 'authors' | 'regularAuthors' | 'fixes'> {
  const tally = new HistoryTally(present);
  for (const [index, commit] of commits.entries()) tally.add(commit, index); // newest first
  const files = fileHistories(tally);
  const regularAuthors = [...tally.commitsBy.values()].filter((n) => n >= HISTORY_DEFAULTS.regularAuthorCommits).length;
  const shown: CommitFact[] = commits.map((c) => ({ id: c.id, at: isoOf(c.time), subject: c.subject, fix: c.fix, files: c.changes.length }));
  return { commits: shown, files, coupling: changeCouplings(tally, files).slice(0, MAX_PAIRS), authors: tally.lastActive.size, regularAuthors, fixes: tally.fixes };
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
    // The analyzed directory's own history, its paths as the analysis names them: a package of a larger
    // repository reads the commits that touched it, never the whole repository's
    '--format=%x1e%H%x1f%ct%x1f%aE%x1f%s%x1f%aN', '--name-status', '--relative', 'HEAD', '--', '.',
  ]);
  const commits = parseLog(log, boundary);
  const untracked = (await git(root, ['ls-files', '-z', '--others', '--exclude-standard'])).split('\0').filter((p) => p && present.has(p)).sort();
  const reachedCap = log.split('\x1e').filter((b) => b.trim()).length >= maxCommits;
  const oldest = commits.length > 0 ? commits[commits.length - 1]!.time : headTime;
  const read = historyOf(commits, present);
  return {
    window: {
      since: new Date(since * 1000).toISOString(),
      until: new Date(headTime * 1000).toISOString(),
      first: new Date((commits.length > 0 && (reachedCap || boundary.size > 0) ? oldest : since) * 1000).toISOString(),
      commits: commits.length,
      // The clone stops inside the window, or the cap cut it short
      truncated: reachedCap || (boundary.size > 0 && oldest > since),
    },
    authors: read.authors,
    regularAuthors: read.regularAuthors,
    fixes: read.fixes,
    commits: read.commits,
    files: read.files,
    uncommitted: untracked,
    coupling: read.coupling,
  };
}
