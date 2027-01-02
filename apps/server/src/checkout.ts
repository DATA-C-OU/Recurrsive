/**
 * The repositories a server analyzes, fetched from their git addresses: what
 * address may be reached and how, what a remote holds now, the clone an
 * analysis reads (its size held to what the server takes), and its removal.
 */

import * as path from 'node:path';
import { execFile } from 'node:child_process';
import { access, lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { PRODUCT, createLogger, HISTORY_DEFAULTS, plural, counted } from '#core';
import { FETCH_VERSIONS, git, gitLine, versionsToFetch } from '#engine';
import { limit } from './config/limits.js';
import { explainCloneFailure, gitAuthEnv, signedFor } from './git-credentials.js';
import { analysedPathOf, gitUrlProblem, isGitUrl } from './project-records.js';
import { assertPublicUrl } from './security/outbound.js';
import { cloneRoot, isWithin } from './security/paths.js';

const execFileAsync = promisify(execFile);

const logger = createLogger({ context: { component: 'server:checkout' } });

/** Whether a path exists, without blocking the event loop. */
async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** What makes a git address one the server may reach; throws saying which it is not. The same for a clone and for a question asked of a remote. */
async function assertReachableGitUrl(gitUrl: string): Promise<void> {
  // Validate URL to prevent SSRF and injection
  if (/[\x00-\x1f\x7f]/.test(gitUrl)) {
    throw new Error('Git URL contains invalid control characters');
  }
  // Credentials never travel in the URL (it is logged and stored with the project);
  // private repositories use a per-host token from Settings → Repository access.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(gitUrl)) {
    throw new Error('Remove the credentials from the git URL; an admin can add a read-only token for its host under Settings → Repository access.');
  }
  const problem = gitUrlProblem(gitUrl);
  if (problem) throw new Error(`The git URL ${problem}.`);
  await assertPublicUrl(gitUrl);
}

/** How git may reach a remote: https only (http when allowed), never file://, ssh://, ext:: …; no redirects to other hosts. */
function gitTransport(): string[] {
  return [
    '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always',
    '-c', `protocol.http.allow=${process.env['NODE_ENV'] !== 'production' || process.env['OUTBOUND_ALLOW_HTTP'] === 'true' ? 'always' : 'never'}`,
    '-c', 'http.followRedirects=false',
  ];
}

/** `<commit>\t<ref>` lines, as `ls-remote` and `for-each-ref` print them, by branch. */
function headsFrom(lines: string): Map<string, string> {
  return new Map(lines.split('\n').flatMap((line) => {
    const [commit, ref] = line.trim().split(/\s+/);
    return commit && ref ? [[ref, commit] as [string, string]] : [];
  }));
}

/**
 * The branches a repository has and the commit each is at: what tells one
 * repository from another, whatever its address. Of a git address, asked of
 * the remote under the protections of a clone; of a directory, read from it.
 */
export async function repositoryHeads(repository: string): Promise<Map<string, string>> {
  if (!/^(https?|git):\/\//i.test(repository)) {
    const { stdout } = await execFileAsync('git', ['-C', repository, 'for-each-ref', '--format=%(objectname)\t%(refname)', 'refs/heads'], { timeout: 30_000, maxBuffer: 10 * 1024 * 1024 });
    return headsFrom(stdout);
  }
  return headsFrom(await askRemote(['--heads', '--', repository], repository));
}

/** What a remote answers to `ls-remote`, asked under the protections of a clone. */
async function askRemote(what: readonly string[], repository: string): Promise<string> {
  await assertReachableGitUrl(repository);
  const authEnv = await gitAuthEnv(repository);
  const { stdout } = await execFileAsync('git', [...gitTransport(), 'ls-remote', ...what], {
    timeout: 30_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv },
  });
  return stdout;
}

/**
 * The commit an analysis would read now: that of the branch, or of the
 * repository's default one. Null for a directory git keeps no commit of.
 * @throws with the reason a clone would give, or that the branch is not there.
 */
export async function headOf(repository: string, branch: string | null): Promise<string | null> {
  if (!isGitUrl(repository)) {
    return execFileAsync('git', ['-C', repository, 'rev-parse', '--verify', '--quiet', 'HEAD'], { timeout: 30_000 }).then(({ stdout }) => stdout.trim() || null, () => null);
  }
  const ref = branch ? `refs/heads/${branch}` : 'HEAD';
  let answer: Map<string, string>;
  try {
    answer = headsFrom(await askRemote(['--', repository, ref], repository));
  } catch (err) {
    throw new Error(explainCloneFailure(repository, err instanceof Error ? err.message : String(err)));
  }
  // git answers with every ref that ends so (`refs/heads/x/refs/heads/main`, `refs/remotes/origin/HEAD`): the one that is it
  const commit = answer.get(ref);
  if (!commit) throw new Error(branch ? `The repository has no branch "${branch}".` : 'The repository has no commit yet.');
  return commit;
}

/** The branch a remote repository starts from, asked of it now; null where it does not answer, or does not say. */
export async function defaultBranchOf(repository: string): Promise<string | null> {
  const answer = await askRemote(['--symref', '--', repository, 'HEAD'], repository).catch(() => '');
  return /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(answer)?.[1] ?? null;
}

/**
 * Whether a repository can be fetched as an analysis would fetch it, asked
 * of the remote now: an analysis that waits its turn clones later, and what
 * is wrong with its address is said when it is given.
 * @throws with the reason a clone would give, or that the branch is not there.
 */
export async function assertFetchable(gitUrl: string, branch: string | null): Promise<void> {
  let heads: Map<string, string>;
  try {
    heads = await repositoryHeads(gitUrl);
  } catch (err) {
    throw new Error(explainCloneFailure(gitUrl, err instanceof Error ? err.message : String(err)));
  }
  if (branch && !heads.has(`refs/heads/${branch}`)) throw new Error(`The repository has no branch "${branch}".`);
}

/**
 * Clone a git repository to a temporary directory for analysis.
 *
 * The files of the commit analyzed, and the history the analysis reads (the
 * window before that commit, HISTORY_DEFAULTS.days long, {@link fetchWindow})
 * without the contents of older versions: a blobless clone holds commits and
 * trees, which is most of what history needs, and fetches no file but the
 * checkout's. The few older
 * versions the analysis compares are fetched after it ({@link fetchOlderVersions}).
 * Returns the local path where the repo was cloned. A checkout larger than
 * MAX_REPOSITORY_FILES files or MAX_REPOSITORY_MB
 * megabytes (without .git) is removed and refused ({@link RepositoryTooLargeError}).
 */
export async function cloneRepository(gitUrl: string, branch: string | null = null): Promise<string> {
  await assertReachableGitUrl(gitUrl);

  // The directory each project is analyzed in (one per repository and branch); never anything outside the clone root
  const cloneDir = analysedPathOf(gitUrl, branch);
  if (!isWithin(cloneRoot(), cloneDir) || cloneDir === cloneRoot()) {
    throw new Error(`Refusing to clone into ${cloneDir}: it is not inside the clone directory.`);
  }

  // If directory already exists from a previous clone, remove it
  if (await exists(cloneDir)) {
    logger.info(`Removing previous clone at ${cloneDir}`);
    await rm(cloneDir, { recursive: true, force: true });
  }

  await mkdir(path.dirname(cloneDir), { recursive: true });

  logger.info(`Cloning ${gitUrl} → ${cloneDir} (the last ${plural(HISTORY_DEFAULTS.days, 'day')} of its history, without older file contents)`);
  const startTime = Date.now();
  const authEnv = await gitAuthEnv(gitUrl); // its own errors are already actionable

  try {
    await execFileAsync(
      'git',
      [
        ...gitTransport(),
        // Symbolic links are checked out as plain files holding their target, so nothing in a clone points outside it
        '-c', 'core.symlinks=false',
        'clone', '--filter=blob:none', '--depth', '1', '--single-branch', '--no-tags', ...(branch ? ['--branch', branch] : []), '--', gitUrl, cloneDir,
      ],
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv } },
    );
    await fetchWindow(cloneDir, authEnv);
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logger.info(`Clone completed in ${elapsed}s → ${cloneDir}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Git clone failed: ${message}`);
    await rm(cloneDir, { recursive: true, force: true }).catch(() => undefined); // a timed-out clone leaves a partial checkout
    throw new Error(explainCloneFailure(gitUrl, message));
  }

  await refuseTooLarge(cloneDir, gitUrl);
  await fetchOlderVersions(cloneDir, authEnv);
  return cloneDir;
}

/** How many commits past the window's start are asked for, until every commit the clone begins at is older than the window. */
const PAST_THE_WINDOW = [1, 16, 128];

/** How far back a clone goes where its server cannot be asked for a span of time: about what a year of a busy repository holds. */
const COMMITS_WITHOUT_A_DATE = 3000;

/**
 * The history the analysis reads, added to a clone of one commit: every
 * commit of the window before that commit's own time, and far enough past
 * its start that the clone itself shows it holds the whole window (each
 * commit it begins at is older than the window). One step past is enough
 * where commits are dated in the order they were made; where one is not (a
 * branch rebased with its old dates), a few more are. Asked for by date, a
 * quiet repository's history is a few commits and a busy one's is all of
 * its year, where a count of commits was too many for the first and too few
 * for the second. A server that cannot be asked by date is asked for a count.
 */
async function fetchWindow(cloneDir: string, authEnv: Record<string, string>): Promise<void> {
  const run = (...args: string[]) => execFileAsync('git', ['-C', cloneDir, ...gitTransport(), ...args], { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv } });
  const headTime = Number((await run('log', '-1', '--format=%ct', 'HEAD')).stdout.trim());
  const since = headTime - HISTORY_DEFAULTS.days * 86_400;
  /** Whether a commit the clone begins at is newer than the window's start: what came before it there is not known to be older. */
  const beginsInside = async (): Promise<boolean> => {
    const begins = (await readFile(path.join(cloneDir, '.git', 'shallow'), 'utf8').catch(() => '')).split('\n').filter(Boolean);
    if (begins.length === 0) return false; // the whole history is here
    // Handed over on standard input: a history with many branches begins at thousands of commits
    const asked = run('log', '--no-walk=unsorted', '--format=%ct', '--stdin');
    asked.child.stdin?.on('error', () => undefined); // a git that ended early says why itself
    asked.child.stdin?.end(`${begins.join('\n')}\n`);
    const times = (await asked).stdout.split('\n').filter(Boolean).map(Number);
    return times.some((time) => time > since);
  };
  try {
    await run('fetch', '--quiet', '--no-tags', '--filter=blob:none', `--shallow-since=${since}`, 'origin');
    for (const steps of PAST_THE_WINDOW) {
      await run('fetch', '--quiet', '--no-tags', '--filter=blob:none', `--deepen=${steps}`, 'origin');
      if (!(await beginsInside())) break;
    }
  } catch (err) {
    logger.warn(`The history could not be fetched by date (${err instanceof Error ? err.message.split('\n')[0] : String(err)}): the last ${counted(COMMITS_WITHOUT_A_DATE)} commits instead`);
    await run('fetch', '--quiet', '--no-tags', '--filter=blob:none', `--depth=${COMMITS_WITHOUT_A_DATE}`, 'origin');
  }
}

/** A repository larger than the server analyzes is removed before anything reads it, and refused. */
async function refuseTooLarge(cloneDir: string, gitUrl: string): Promise<void> {
  const maxFiles = limit('maxRepositoryFiles');
  const maxMb = limit('maxRepositoryMb');
  const size = await measureCheckout(cloneDir, { files: maxFiles, bytes: maxMb * 1024 * 1024 });
  if (size.files > maxFiles || size.bytes > maxMb * 1024 * 1024) {
    await rm(cloneDir, { recursive: true, force: true }).catch(() => undefined);
    const over = size.files > maxFiles
      ? `more than ${plural(maxFiles, 'file')} (without .git), the most this server analyzes (${PRODUCT.setting('MAX_REPOSITORY_FILES')})`
      : `more than ${counted(maxMb)} MB of files (without .git), the most this server analyzes (${PRODUCT.setting('MAX_REPOSITORY_MB')})`;
    logger.warn(`Clone of ${gitUrl} removed: ${over}`);
    throw new RepositoryTooLargeError(`The repository has ${over}. Its clone was removed; an operator can raise the limit.`);
  }
}

/** A commit as git names one in full: what a remote is asked for by it is that, and never an option. */
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/**
 * A project's files as they are at one commit, in the directory `into` under
 * the clone root: what work on a commit reads and writes, beside whatever
 * analysis of the same project runs, and with nothing done to a directory of
 * somebody else's. No history comes with it. Returns where the project is in
 * it (a project can be a directory of its repository).
 */
export async function filesAt(repository: string, commit: string, into: string): Promise<string> {
  if (!isWithin(cloneRoot(), into) || into === cloneRoot()) throw new Error(`Refusing to write into ${into}: it is not inside the clone directory.`);
  if (!COMMIT.test(commit)) throw new Error(`"${commit}" is not a commit.`);
  await mkdir(into, { recursive: true });
  if (!isGitUrl(repository)) {
    const [top, prefix] = [await gitLine(repository, ['rev-parse', '--show-toplevel']), await gitLine(repository, ['rev-parse', '--show-prefix'])];
    await git(repository, ['-c', 'core.symlinks=false', 'clone', '--quiet', '--shared', '--no-checkout', '--no-tags', '--config', 'core.symlinks=false', '--', top, into]);
    await git(into, ['checkout', '--quiet', '--detach', commit]);
    return path.join(into, prefix);
  }
  await assertReachableGitUrl(repository);
  const authEnv = await gitAuthEnv(repository); // its own errors are already actionable
  await git(into, ['init', '--quiet']);
  await git(into, ['config', 'core.symlinks', 'false']);
  try {
    await execFileAsync('git', ['-C', into, ...gitTransport(), 'fetch', '--quiet', '--depth', '1', '--no-tags', '--', repository, commit], { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv } });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/not our ref|unadvertised object|couldn't find remote ref|no such remote ref/i.test(message)) {
      throw new Error(`Commit ${commit.slice(0, 10)} can no longer be fetched: the branch it was on was rewritten or deleted. Analyze the project again, and ask once more.`);
    }
    throw new Error(explainCloneFailure(repository, message));
  }
  await git(into, ['checkout', '--quiet', '--detach', commit]);
  await refuseTooLarge(into, repository);
  return into;
}

/** Who git signs in as to write to a repository: never the read-only token it is cloned with. */
export interface SignsIn {
  username: string;
  token: string;
}

/** Branches tried, at most, when the first is taken. */
const NAMES = 9;

/** A push, under the protections of a clone: what the remote says of a refusal is the error. */
async function push(root: string, repository: string, args: readonly string[], as: SignsIn): Promise<void> {
  await assertReachableGitUrl(repository);
  try {
    await execFileAsync('git', ['-C', root, ...gitTransport(), 'push', '--quiet', '--no-verify', ...args], {
      timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...signedFor(new URL(repository).host.toLowerCase(), as) },
    });
  } catch (err) {
    const said = String((err as { stderr?: unknown }).stderr ?? (err instanceof Error ? err.message : err));
    const lines = said.split('\n').map((l) => l.replace(/^(?:remote|error|fatal):\s*/, '').trim()).filter((l) => l !== '' && !/^(?:To |hint:)/.test(l));
    throw new Error(lines.slice(0, 4).join('; ').slice(0, 500) || 'git push failed');
  }
}

/**
 * Pushes a commit as a branch that was not there: called so, or so with a
 * number where that is taken. No branch that was there is written to.
 * @returns what the branch is called
 */
export async function pushNewBranch(root: string, repository: string, { commit, called }: { commit: string; called: string }, as: SignsIn): Promise<string> {
  for (let nth = 1; ; nth++) {
    const branch = nth === 1 ? called : `${called}-${nth}`;
    const ref = `refs/heads/${branch}`;
    try {
      // The lease is on nothing: a branch of that name refuses it
      await push(root, repository, [`--force-with-lease=${ref}:`, '--', repository, `${commit}:${ref}`], as);
      return branch;
    } catch (err) {
      if (nth === NAMES || !(err instanceof Error && /stale info|already exists/i.test(err.message))) throw err;
    }
  }
}

/** Removes a branch that was pushed, as long as it is where it was left. */
export const removeBranch = (root: string, repository: string, { commit, branch }: { commit: string; branch: string }, as: SignsIn): Promise<void> =>
  push(root, repository, [`--force-with-lease=refs/heads/${branch}:${commit}`, '--', repository, `:refs/heads/${branch}`], as);

/**
 * Fetches the older versions of files that the analysis reads from the
 * history (what the repairs of the last year changed), all in one request:
 * left to git, each would be a request of its own, from an analysis that
 * asks no remote for anything. Where they cannot be fetched the analysis
 * goes on, and says which rule it could not run.
 */
async function fetchOlderVersions(cloneDir: string, authEnv: Record<string, string>): Promise<void> {
  try {
    const startTime = Date.now();
    const versions = await versionsToFetch(cloneDir);
    if (versions.length === 0) return;
    const fetching = execFileAsync('git', ['-C', cloneDir, ...gitTransport(), ...FETCH_VERSIONS], { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv } });
    fetching.child.stdin?.on('error', () => undefined); // a git that ended early says why itself
    fetching.child.stdin?.end(`${versions.join('\n')}\n`);
    await fetching;
    logger.info(`Fetched ${plural(versions.length, 'older version')} of files in ${((Date.now() - startTime) / 1000).toFixed(1)}s`);
  } catch (err) {
    logger.warn(`Older versions of files could not be fetched: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A clone larger than the server analyzes (MAX_REPOSITORY_FILES, MAX_REPOSITORY_MB). */
export class RepositoryTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryTooLargeError';
  }
}

/**
 * The files of a checkout and their bytes, without `.git` at its root,
 * never following a symbolic link (a link counts as itself). Counting stops
 * as soon as either total passes `stopAt`: a repository far over the limit
 * is not walked to its end.
 */
export async function measureCheckout(dir: string, stopAt: { files: number; bytes: number }): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const pending = [dir];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (current === dir && entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
        continue;
      }
      files++;
      bytes += (await lstat(full)).size;
      if (files > stopAt.files || bytes > stopAt.bytes) return { files, bytes };
    }
  }
  return { files, bytes };
}

/**
 * Clean up a previously cloned repository.
 */
export async function removeClone(cloneDir: string): Promise<void> {
  if (isWithin(cloneRoot(), cloneDir) && cloneDir !== cloneRoot() && (await exists(cloneDir))) {
    try {
      await rm(cloneDir, { recursive: true, force: true });
      logger.info(`Cleaned up clone at ${cloneDir}`);
    } catch (err) {
      logger.warn(`Failed to clean up clone: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
