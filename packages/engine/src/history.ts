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

import { readFile } from 'node:fs/promises';
import { HISTORY_DEFAULTS, redactSecrets, repairsItsFiles, inTextOrder } from '#core';
import type { ChangeCoupling, CommitFact, FileHistory, HistoryFact } from '#core';
import { git } from './git.js';
import { canMiss, missedRepairs, versionsLacking, type RepairedFile } from './repairs.js';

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
  /** Its full id; ten characters of it are shown. */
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
const TYPED_FIX = /^(fix|hotfix|revert)(\([^)]*\))?!?:|^revert(ed|s)?\b/i;
/** A commit made once more, by the name git gives it: it is what it was. */
const AGAIN = /^(?:reapply|reland)\s+"(.+)"/i;
/** Words that name a fault: a commit that speaks of one repairs it. */
const FAULT = /\b(bug(s|fix(es)?)?|hotfix(es)?|regression(s)?|defect(s)?|crash(es|ed|ing)?|broken)\b/i;
/** A subject that says what a fix is, or what is none: it speaks of fixes and makes none. */
const ABOUT_FIXES = /\b(not|never|no|without)\s+(a\s+|the\s+|any\s+)?(bug\s*)?fix(es)?\b|\b(is|are|as|counts?\s+as)\s+(a|an|the)\s+fix\b/i;

/** Words after which "fix" is what is done: "to fix", "and fixes", "this fixes", "should fix". */
const BEFORE_A_VERB = new Set(['and', 'to', 'then', 'also', 'now', 'that', 'which', 'it', 'should', 'will', 'would', 'must', 'can', 'could', 'may', 'might', 'finally', 'properly', 'really', 'hopefully', 'we', 'i', 'but', 'attempt', 'attempts', 'try', 'tries', 'trying', 'started', 'start']);
/** Words that make what follows a thing spoken of: "its fix", "the validation fix", "after the fixes", "with fixed salts". */
const BEFORE_A_NOUN = new Set(['a', 'an', 'the', 'its', 'their', 'his', 'her', 'our', 'your', 'my', 'this', 'these', 'those', 'each', 'every', 'any', 'no', 'what', 'whose', 'of', 'with', 'without', 'after', 'before', 'how', 'per']);
/** Words after which "fixed" says of a thing that it does not change: "use fixed columns", "keep a fixed order". */
const BEFORE_WHAT_STAYS = new Set([...BEFORE_A_NOUN, 'use', 'uses', 'using', 'keep', 'keeps', 'stay', 'stays', 'remain', 'remains']);
/** What a fix is a part of the name of: a "fix prompt", a "fix loop", a "fix flag" are features. */
const NAMED_AFTER_A_FIX = /^\s+(prompt|loop|plan|flag|feature|button|menu|hint|suggestion|command|mode|option|rate|commit|action|step)s?\b/i;
/** What stays as it is: "fixed width", "fixed-size", "fixed point". */
const STAYS = /^(-|\s+(width|size|point|position|height|length|rate|price|cost)s?\b)/i;

/**
 * Whether a subject uses "fix" for what the commit does, not for what it
 * speaks of. A product that finds and fixes things speaks of fixes in every
 * other subject ("shown with its code and its fix", "a plan says how a fix is
 * verified"), and so does any project with a quick fix or an auto-fix: those
 * are features. Each use is read by its place: at the start of a clause, or
 * after a word that leads to a verb, it is done ("Fix the limit", "lint:
 * fix", "and fixes #12"); as the name of what the commit is, too ("lint fix",
 * "minor fixes"); after a word that makes it a thing spoken of, it is not
 * ("its fix", "after the validation fix", "with fixed salts").
 */
function repairs(subject: string): boolean {
  // What stands between double quotes is a name ("Add the "Fix it" button"); an apostrophe says nothing of what a word does
  const text = subject.replace(/"[^"]*"|“[^”]*”/g, ' … ').replace(/["'`“”‘’]/g, '');
  for (const use of text.matchAll(/(?<![\p{L}\p{N}_])fix(es|ed|ing)?(?![\p{L}\p{N}_])/giu)) {
    const [before, after] = [text.slice(0, use.index), text.slice(use.index + use[0].length)];
    if (before.endsWith('--')) continue; // a flag
    // The words that lead up to it in its clause; none when it begins one
    const led = /[\p{L}\p{N}]+(?:[ \t]+[\p{L}\p{N}]+)*[ \t]+$/u.exec(before)?.[0].trim().toLowerCase().split(/[ \t]+/) ?? [];
    const previous = led.at(-1);
    const form = (use[1] ?? '').toLowerCase();
    if (form === 'ed') {
      if (STAYS.test(after)) continue;
      if (previous !== undefined && BEFORE_WHAT_STAYS.has(previous)) continue; // "with fixed salts", "a fixed limit"
      return true; // "Fixed the header", "the script fixed to avoid it", "…, fixed"
    }
    if (form === '' && (/^\s+for\b/i.test(after) || /^\s+(#\d|[A-Z][A-Z0-9]+-\d)/.test(after))) return true; // "a fix for the crash", "fix #12"
    if (form === 'es' && /^\s+(#\d|[A-Z][A-Z0-9]+-\d)/.test(after)) return true;
    if (previous === undefined || BEFORE_A_VERB.has(previous)) return true;
    if (form === '' && NAMED_AFTER_A_FIX.test(after)) continue;
    // "this fixes the limit" does it; "this fix" is spoken of
    if (form === 'es' && previous === 'this') return true;
    if (led.slice(-3).some((word) => BEFORE_A_NOUN.has(word))) continue;
    return true; // what the commit is: "lint fix", "minor fixes", "started fixing"
  }
  return false;
}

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

/**
 * What checks or builds the code, named as what is fixed: "the build", "api
 * tests", "lint"; and by what it says: "all lint errors", "PageHeader type
 * errors", "SCSS warnings". The formatting of a label is the product's own.
 */
const CHECKS = [
  /^(?:\S+\s+)*(?:tests?|specs?|builds?|ci|(?:es|ts|type|style)?lint(?:er|ers|ing|s)?|test (?:assertions?|expectations?|snapshots?|race))$/i,
  /^(?:(?:the|all|some|code)\s+)*(?:formatting|types?|typings?|compilation)$/i,
  // a rule of a linter, named after it: "eslint no-continue"
  /^(?:eslint|tslint|stylelint|prettier|mypy|pyright|ruff|flake8|pylint|clippy|rubocop|golangci\S*|phpstan|psalm)\b/i,
  /\b(?:tests?|builds?|ci|compil\w+|types?|typescript|type[ -]?check\w*|(?:es|ts|type|style)?lint\w*|prettier|biome|tsc|mypy|pyright|ruff|flake8|pylint|clippy|rubocop|golangci\S*|phpstan|psalm|s?css|sass|deprecation)\s+(?:errors?|issues?|failures?|warnings?|violations?|complaints?|problems?|clean-?ups?)$/i,
];
const isACheck = (what: string): boolean => CHECKS.some((check) => check.test(what.trim()));
/** Where the name of what is fixed ends: how, where and what else come after it. */
const ENDS = '(?=\\s*(?:$|[,.;:()/&\u2013\u2014]|\\s(?:by|in|for|after|on|to|with|and|when|during|from|of|across|again)\\b))';
/** "fix: resolve all lint errors": the description of a typed commit. */
const TYPED = new RegExp(`^fix(?:\\([^)]*\\))?!?:\\s+([^,.;:()/&]+?)${ENDS}`, 'i');
/** "Fix the build", "and fix unit tests": what the commit says it fixes. */
const FIXED = new RegExp(`\\bfix(?:es|ed|ing)?\\s+([^,.;:()/&\u2013\u2014]+?)${ENDS}`, 'gi');
/** "lint fix", "frontend test fix": the name of what the commit is. */
const NAMED_FIX = /([^\s,.;:()]+)\s+fix(?:es)?(?=\s*(?:$|[,.;:()]|\sagain\b))/gi;
/** Something fixed in the tests: "Fix the selector in login component tests". */
const IN_THE_TESTS = /\b(?:in|of|for)\s+(?:[^\s,.;:]+\s+){0,3}(?:tests?|specs?)\b/i;

/**
 * Whether what a commit repairs, by its subject, is what checks the code or
 * builds it (the tests, the build, the types, what a linter says) and nothing
 * else: no fault of what the code does.
 */
function repairsTheChecks(subject: string): boolean {
  if (/^fix\((?:ci|tests?|lint|build|types?|typings?)\)!?:/i.test(subject) || IN_THE_TESTS.test(subject)) return true;
  if (isACheck(TYPED.exec(subject)?.[1] ?? '')) return true;
  const fixed = [...subject.matchAll(FIXED), ...subject.matchAll(NAMED_FIX)].map((m) => m[1]!);
  return fixed.length > 0 && fixed.every(isACheck);
}

/** Whether a commit subject says the commit repairs a fault of the code: not of its build, its tests, its types or what a linter says of it. */
export function isFix(subject: string): boolean {
  if (NOT_CORRECTIVE.test(subject) || /\btypos?\b/i.test(subject) || repairsTheChecks(subject)) return false;
  if (TYPED_FIX.test(subject)) return true;
  const again = AGAIN.exec(subject)?.[1];
  if (again !== undefined) return isFix(again);
  // "a disappearance is not a fix", "analyzing again is a fix": they speak of fixes
  if (ABOUT_FIXES.test(subject)) return false;
  return FAULT.test(subject) || repairs(subject);
}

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
    read.push({ id: hash, time: Number(time), email, name: name.trim(), subject: shownSubject(subject), fix: isFix(subject), changes });
  }
  const automatedNames = new Set(read.filter((c) => c.name && isAutomated(c.email, c.name)).map((c) => c.name));
  return read.map(({ email, name, ...commit }) => ({
    ...commit,
    author: isAutomated(email, name) || automatedNames.has(name) ? '' : email.toLowerCase(),
  }));
}

interface FileTally { changes: number[]; fixes: number; authors: Map<string, number>; last: number; added?: number }

/** The names files have now, from the names commits call them by; asked newest first: a rename carries a file's older commits to its current name. */
class NamesNow {
  /** A name in older commits → the name it has now. */
  private readonly current = new Map<string, string>();

  constructor(private readonly present: ReadonlySet<string>) {}

  /** The name the file a commit changed has now; none for one that is no longer in the tree. */
  of(change: Commit['changes'][number]): string | undefined {
    const now = this.current.get(change.path) ?? change.path;
    if (change.from) this.current.set(change.from, now); // older commits name it `from`
    return change.status === 'D' || !this.present.has(now) ? undefined : now;
  }
}

/** The files that repairing commits wrote and that are still in the tree, newest first. */
export function repairedFiles(commits: readonly Commit[], present: ReadonlySet<string>): RepairedFile[] {
  const names = new NamesNow(present);
  return commits.flatMap((commit, index) => {
    const repairs = repairsItsFiles({ fix: commit.fix, files: commit.changes.length });
    return commit.changes.flatMap((change) => {
      const now = names.of(change);
      return repairs && now !== undefined ? [{ commit: index, id: commit.id, path: change.path, now }] : [];
    });
  });
}

/**
 * The commits read once, newest first: what was done to each file that is
 * still in the tree, by whom, and which files changed together.
 */
class HistoryTally {
  private readonly names: NamesNow;
  readonly perFile = new Map<string, FileTally>();
  /** How often each pair of files changed in one small commit, by `a\0b`. */
  readonly together = new Map<string, number>();
  /** Commits small enough to say which files belong together. */
  readonly small = new Set<number>();
  /** Each author's latest commit: read here, never kept. */
  readonly lastActive = new Map<string, number>();
  readonly commitsBy = new Map<string, number>();
  fixes = 0;

  constructor(present: ReadonlySet<string>) {
    this.names = new NamesNow(present);
  }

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
      const now = this.names.of(change);
      if (now === undefined) continue;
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
  const shown: CommitFact[] = commits.map((c) => ({ id: c.id.slice(0, 10), at: isoOf(c.time), subject: c.subject, fix: c.fix, files: c.changes.length }));
  return { commits: shown, files, coupling: changeCouplings(tally, files).slice(0, MAX_PAIRS), authors: tally.lastActive.size, regularAuthors, fixes: tally.fixes };
}

/** What is read of a repository's log: its commits, newest first, and the window they are from. */
interface Log {
  commits: Commit[];
  headTime: number;
  since: number;
  /** The log was cut at the most commits read. */
  reachedCap: boolean;
  /** The clone begins inside the window: a commit it starts at is newer than the window's start, so what came before it in the window is not there. */
  stopsInside: boolean;
}

/** The commits in the window that ends at HEAD, or undefined when it is not a git repository or has none. */
async function readLog(root: string, options: HistoryOptions): Promise<Log | undefined> {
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

  // A clone that begins before the window holds all of it: each commit it starts at is older than the window's start
  let stopsInside = false;
  if (boundary.size > 0) {
    try {
      // Handed over on standard input: a clone of a history with many branches begins at thousands of commits
      const times = (await git(root, ['log', '--no-walk=unsorted', '--format=%ct', '--stdin'], `${[...boundary].join('\n')}\n`)).split('\n').filter(Boolean).map(Number);
      stopsInside = times.length < boundary.size || times.some((time) => !(time <= since));
    } catch {
      stopsInside = true; // a commit it starts at cannot be read: nothing says where it begins
    }
  }

  const log = await git(root, [
    // Exact renames only (`git mv`): finding an edited rename needs every file's content, which a blobless
    // clone would fetch one by one; an exact one is found from the object ids alone
    'log', '--no-merges', '-M100%', `--max-count=${maxCommits}`, `--since=${since}`,
    // The analyzed directory's own history, its paths as the analysis names them: a package of a larger
    // repository reads the commits that touched it, never the whole repository's
    '--format=%x1e%H%x1f%ct%x1f%aE%x1f%s%x1f%aN', '--name-status', '--relative', 'HEAD', '--', '.',
  ]);
  return { commits: parseLog(log, boundary), headTime, since, reachedCap: log.split('\x1e').filter((b) => b.trim()).length >= maxCommits, stopsInside };
}

/**
 * The history of the repository at `root`, or undefined when it is not a git repository or has no commits.
 *
 * @param maintained - The code of the files a repair could have missed, by path; left out, no repair is looked at.
 */
export async function readHistory(root: string, present: ReadonlySet<string>, options: HistoryOptions = {}, maintained?: ReadonlyMap<string, string>): Promise<HistoryFact | undefined> {
  const log = await readLog(root, options);
  if (!log) return undefined;
  const { commits, headTime, since, reachedCap, stopsInside } = log;
  const untracked = (await git(root, ['ls-files', '-z', '--others', '--exclude-standard'])).split('\0').filter((p) => p && present.has(p)).sort();
  const oldest = commits.length > 0 ? commits[commits.length - 1]!.time : headTime;
  const read = historyOf(commits, present);
  const missed = maintained ? await missedRepairs(root, repairedFiles(commits, present), maintained) : undefined;
  return {
    window: {
      since: new Date(since * 1000).toISOString(),
      until: new Date(headTime * 1000).toISOString(),
      first: new Date((commits.length > 0 && (reachedCap || stopsInside) ? oldest : since) * 1000).toISOString(),
      commits: commits.length,
      // The clone begins inside the window, or the cap cut it short
      truncated: reachedCap || stopsInside,
    },
    authors: read.authors,
    regularAuthors: read.regularAuthors,
    fixes: read.fixes,
    commits: read.commits,
    files: read.files,
    uncommitted: untracked,
    coupling: read.coupling,
    ...(missed ? { missedRepairs: missed } : {}),
  };
}

/**
 * The older versions of files that {@link readHistory} reads and this clone
 * does not hold, as git names them: for whoever clones without them (a
 * clone of the commits and the files of HEAD alone) and can still ask the
 * remote. An analysis asks no remote for anything.
 */
export async function versionsToFetch(root: string, options: HistoryOptions = {}): Promise<string[]> {
  const log = await readLog(root, options);
  if (!log) return [];
  const present = (await git(root, ['ls-files', '-z'])).split('\0').filter(Boolean);
  return versionsLacking(root, repairedFiles(log.commits, new Set(present)).filter(canMiss));
}

/**
 * How git is asked for them, all in one request (their names on its standard
 * input), as it asks for one that is missing: left to itself it would ask
 * for each apart.
 */
export const FETCH_VERSIONS: readonly string[] = [
  '-c', 'fetch.negotiationAlgorithm=noop',
  'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-auto-maintenance', '--recurse-submodules=no', '--filter=blob:none', '--stdin', 'origin',
];
