/**
 * A change opened as a pull request in a project's repository on GitHub: what
 * a proven fix (fixes.ts) becomes when a person presses for it. An admin
 * allows it for a project first, for it writes there with the host's token
 * (github.ts).
 *
 * What is opened is what was proven, to the byte: the change is made on the
 * files of the commit it was proven on, in git's own index, and GitHub's
 * answer has to name the same tree. It goes on a branch of its own that
 * starts from that commit; no branch that was there is written to, nothing is
 * merged, and when the pull request cannot be opened the branch goes again.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createLogger, nowISO } from '@recurrsive/core';
import { git, gitLine } from '@recurrsive/engine';
import type { ProjectRecord } from '../project-records.js';
import { store } from '../store.js';
import { callGitHub, GitHubError, lookAt, repositoryOfProject, told, type GitHubRepository } from './github.js';

const execFileAsync = promisify(execFile);
const logger = createLogger({ context: { component: 'server:pull-requests' } });

const ALLOWED = 'pull_request_projects';

/** A project whose proven fixes may be opened as pull requests, and who allowed it. */
export interface PullRequestsAllowed {
  projectId: string;
  repository: GitHubRepository;
  enabledAt: string;
  enabledBy: string;
}

export const listAllowed = (): Promise<PullRequestsAllowed[]> => store.all<PullRequestsAllowed>(ALLOWED);

export const isAllowed = (projectId: string): Promise<boolean> => store.has(ALLOWED, projectId);

/** Allow it for a project: its repository must be on a GitHub host whose token can read it and its pull requests. */
export async function allowPullRequests(project: ProjectRecord, by: string): Promise<void> {
  const repository = repositoryOfProject(project);
  await callGitHub(repository, 'pull requests', 'GET', '/pulls?per_page=1');
  const before = await store.get<PullRequestsAllowed>(ALLOWED, project.id);
  await store.set<PullRequestsAllowed>(ALLOWED, project.id, { projectId: project.id, repository, enabledAt: before?.enabledAt ?? nowISO(), enabledBy: before?.enabledBy ?? by });
}

/** Stop it; those that were opened stay as they are. */
export const stopPullRequests = (projectId: string): Promise<boolean> => store.delete(ALLOWED, projectId);

/** A pull request that was opened, as it is kept and read. */
export interface PullRequest {
  number: number;
  url: string;
  /** The branch it is on, and the one it asks to go into. */
  branch: string;
  into: string;
  opened_by: string | null;
  opened_at: string;
}

/** A change to open. */
export interface ToOpen {
  /** The project's files as they are at the commit the change was proven on, in a directory of this work's own. */
  root: string;
  commit: string;
  /** The change as `git apply` takes it. */
  patch: string;
  /** What its branch is called; one that is taken gets a number after it. */
  branch: string;
  /** The branch it goes into; null for the repository's default one. */
  into: string | null;
  title: string;
  body: string;
  /** What its commit says. */
  message: string;
}

/** Branches tried, at most, when the first is taken. */
const NAMES = 9;

/** One file as the change leaves it, as git's index has it; `sha` is null for one that goes. */
interface ChangedFile { path: string; mode: string; sha: string | null }

/** Makes the change in the index of a checkout: the tree it gives, and each file it changes. */
async function made(root: string, patch: string): Promise<{ from: string; tree: string; files: ChangedFile[] }> {
  await git(root, ['apply', '--index', '--whitespace=nowarn', '-'], patch);
  // `:<mode> <mode> <sha> <sha> <what>`, then the path: each ends with a NUL
  const words = (await git(root, ['diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '-z', 'HEAD'])).split('\0').filter((w) => w !== '');
  const files = Array.from({ length: words.length / 2 }, (_, i): ChangedFile => {
    const [before = '', after = '', , sha = '', what] = words[2 * i]!.slice(1).split(' ');
    const path = words[2 * i + 1]!;
    return what === 'D' ? { path, mode: before, sha: null } : { path, mode: after, sha };
  });
  return { from: await gitLine(root, ['rev-parse', 'HEAD^{tree}']), tree: await gitLine(root, ['write-tree']), files };
}

/** What a file holds, to the byte, in the base64 GitHub takes it in. */
async function contentOf(root: string, sha: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', root, 'cat-file', 'blob', sha], { encoding: 'buffer', maxBuffer: 50 * 1024 * 1024 });
  return stdout.toString('base64');
}

/** GitHub holds what this server holds: git names a content by its hash, so the names are compared. */
function same(repo: GitHubRepository, what: string, ours: string, theirs: string): void {
  if (ours !== theirs) throw new GitHubError(422, `${repo.host} did not keep ${what} as it was proven, so nothing was opened.`, 'GITHUB_REFUSED');
}

/** A new branch at a commit: called so, or so with a number where that is taken. */
async function newBranch(repo: GitHubRepository, called: string, commit: string): Promise<string> {
  for (let nth = 1; ; nth++) {
    const branch = nth === 1 ? called : `${called}-${nth}`;
    try {
      await callGitHub(repo, 'pull requests', 'POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit });
      return branch;
    } catch (err) {
      const isTaken = err instanceof GitHubError && err.answered === 422 && /already exists/i.test(err.message);
      if (!isTaken || nth === NAMES) throw err;
    }
  }
}

/**
 * Open a change as a pull request.
 * @throws {GitHubError} what GitHub refused, and what the token lacks where that is why.
 */
export async function openPullRequest(repo: GitHubRepository, { root, commit, patch, branch: called, into, title, body, message }: ToOpen, by: string | null): Promise<PullRequest> {
  const ask = (method: string, path: string, asked?: unknown): Promise<unknown> => callGitHub(repo, 'pull requests', method, path, asked);
  const target = into ?? (await lookAt(repo, 'pull requests')).branch;
  const change = await made(root, patch);
  for (const { path, sha } of change.files) {
    if (sha === null) continue;
    same(repo, `\`${path}\``, sha, told(repo, await ask('POST', '/git/blobs', { content: await contentOf(root, sha), encoding: 'base64' }), 'sha'));
  }
  const tree = told(repo, await ask('POST', '/git/trees', { base_tree: change.from, tree: change.files.map(({ path, mode, sha }) => ({ path, mode, type: 'blob', sha })) }), 'sha');
  same(repo, 'the change', change.tree, tree);
  const head = told(repo, await ask('POST', '/git/commits', { message, tree, parents: [commit] }), 'sha');
  const branch = await newBranch(repo, called, head);
  try {
    const opened = await ask('POST', '/pulls', { title, body, head: branch, base: target });
    return { number: Number(told(repo, opened, 'number')), url: told(repo, opened, 'html_url'), branch, into: target, opened_by: by, opened_at: nowISO() };
  } catch (err) {
    // A branch nobody asked for on its own does not stay behind
    await ask('DELETE', `/git/refs/heads/${branch}`).catch((left: unknown) => logger.warn(`The branch ${branch} of ${repo.owner}/${repo.name} could not be removed: ${String(left)}`));
    throw err;
  }
}

/**
 * A model's words where GitHub would act on them: a name after an at sign is
 * called, "fixes #12" closes an issue, an address is loaded. Each is kept as
 * text by a space of no width inside it.
 */
export const asText = (words: string): string => words.replaceAll(/[@<]|#(?=\d)|\bGH-(?=\d)|:(?=\/\/)/gi, '$&\u200b');

/** What of a repository's record is used elsewhere: `owner/name`. */
export const nameOf = (repo: GitHubRepository): string => `${repo.owner}/${repo.name}`;
