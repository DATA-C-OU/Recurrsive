/**
 * A change opened for review in a project's repository: what a proven fix
 * (fixes.ts) becomes when a person presses for it, a pull request on GitHub
 * and a merge request on GitLab. An admin allows it for a project first, for
 * it writes there with the host's token (accounts.ts).
 *
 * What is opened is what was proven, to the byte: the change is made on the
 * files of the commit it was proven on, committed there, and that commit is
 * what git pushes, to every host the same way. It goes on a branch of its own
 * that starts from that commit; no branch that was there is written to,
 * nothing is merged, and when it cannot be opened the branch goes again.
 */

import { createLogger, nowISO } from '#core';
import { git, gitLine } from '#engine';
import { pushNewBranch, removeBranch, type SignsIn } from '../checkout.js';
import type { ProjectRecord } from '../project-records.js';
import { store } from '../store.js';
import { accountFor, asking, listAccounts, repositoryAt, WHERE } from './accounts.js';
import { ConnectionError } from './refusals.js';
import type { Person, Place, Reviews } from './system.js';
import { systemOf } from './systems.js';
import type { Words } from './words.js';

const logger = createLogger({ context: { component: 'server:pull-requests' } });

const ALLOWED = 'pull_request_projects';

/** A project whose proven fixes may be opened for review, and who allowed it. */
export interface PullRequestsAllowed {
  projectId: string;
  enabledAt: string;
  enabledBy: string;
}

export const listAllowed = (): Promise<PullRequestsAllowed[]> => store.all<PullRequestsAllowed>(ALLOWED);

export const isAllowed = (projectId: string): Promise<boolean> => store.has(ALLOWED, projectId);

/** A project's repository where its code is reviewed, and how that system does it; null for one on no such system. */
export async function reviewedAt(project: Pick<ProjectRecord, 'repository'>): Promise<{ place: Place; reviews: Reviews } | null> {
  const place = repositoryAt(project.repository, await listAccounts());
  const reviews = place && systemOf(place.system).reviews;
  return place && reviews ? { place, reviews } : null;
}

/** Allow it for a project: its repository must be reached by the account its host has. */
export async function allowPullRequests(project: ProjectRecord, by: string): Promise<void> {
  const its = await reviewedAt(project);
  if (!its) throw new ConnectionError(400, `${project.name} is at ${project.repository}, which is no repository on a system connected here: connect its host under ${WHERE}.`, 'NOT_CONNECTABLE');
  await its.reviews.look(asking(await accountFor(its.place), 'reviews', its.place), its.place);
  const before = await store.get<PullRequestsAllowed>(ALLOWED, project.id);
  await store.set<PullRequestsAllowed>(ALLOWED, project.id, { projectId: project.id, enabledAt: before?.enabledAt ?? nowISO(), enabledBy: before?.enabledBy ?? by });
}

/** Stop it; those that were opened stay as they are. */
export const stopPullRequests = (projectId: string): Promise<boolean> => store.delete(ALLOWED, projectId);

/** One that was opened, as it is kept and read. */
export interface PullRequest {
  /** What people call it there: `#12`, `!12`. */
  label: string;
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
  words: Words;
  /** What its commit says. */
  message: string;
}

/** The change as a commit of its own, on the one it was proven on: by whoever the token is, as everything done with it. */
async function committed(root: string, { commit, patch, message }: Pick<ToOpen, 'commit' | 'patch' | 'message'>, { name, email }: Person): Promise<string> {
  await git(root, ['apply', '--index', '--whitespace=nowarn', '-'], patch);
  const tree = await gitLine(root, ['write-tree']);
  const address = email ?? '';
  const made = await git(root, ['commit-tree', tree, '-p', commit, '-F', '-'], message, {
    GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: address, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: address,
  });
  return made.trim();
}

/**
 * Open a change for review.
 * @throws {ConnectionError} what the system refused, and what the token lacks where that is why.
 */
export async function openPullRequest(project: Pick<ProjectRecord, 'repository'>, { place, reviews }: { place: Place; reviews: Reviews }, { into, title, words, branch: called, root, ...change }: ToOpen, by: string | null): Promise<PullRequest> {
  const account = await accountFor(place);
  const ask = asking(account, 'reviews', place);
  const target = into ?? (await reviews.look(ask, place)).branch;
  const commit = await committed(root, change, account.person);
  const as: SignsIn = { username: reviews.signsInAs, token: account.token };
  const needs = systemOf(place.system).needs.reviews;
  const branch = await pushNewBranch(root, project.repository, { commit, called }, as)
    .catch((err: unknown) => { throw new ConnectionError(422, `${place.host} did not take the branch: ${err instanceof Error ? err.message : String(err)}${needs ? ` (the token needs ${needs})` : ''}.`, 'CONNECTION_REFUSED'); });
  try {
    const opened = await reviews.open(ask, place, { from: branch, into: target, title, words });
    return { label: opened.label, url: opened.url, branch, into: target, opened_by: by, opened_at: nowISO() };
  } catch (err) {
    // A branch nobody asked for on its own does not stay behind
    await removeBranch(root, project.repository, { commit, branch }, as).catch((left: unknown) => logger.warn(`The branch ${branch} of ${place.name} could not be removed: ${String(left)}`));
    throw err;
  }
}
