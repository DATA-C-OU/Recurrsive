/**
 * An opportunity tracked as an issue in its repository's own tracker (GitHub,
 * or GitHub Enterprise), so a team works it where it works everything else
 * while Recurrsive keeps the issue true:
 *
 *   accepted or put in progress → the issue is opened (once)
 *   progress on the next analysis → a comment with the counts
 *   verified by the next analysis → a comment with the evidence, then closed as completed
 *   regressed                    → reopened, with the counts
 *   rejected or archived         → closed as not planned, with the decision's reason
 *   the decision that opened it undone → closed as not planned, saying so
 *
 * A security or privacy opportunity is never opened as an issue on a public
 * repository, where anyone could read how to exploit it before it is fixed:
 * the repository's visibility is read when such an issue would be opened, and
 * the opportunity is counted as withheld instead (report it privately, as a
 * security advisory).
 *
 * Recurrsive's record stays the truth and the issue mirrors it: an issue
 * closed by hand does not change the opportunity. A project is tracked once an
 * admin turns it on; the token (one per host, stored encrypted, never
 * returned or logged) acts for whoever made it, and needs read and write on
 * the repository's issues and nothing else. Calls go through the outbound
 * guard (public addresses only, no redirects followed); a call that fails is
 * kept on the project's record with why, and the work that caused it goes on.
 */

import { CHECK_YOURSELF, createLogger, nowISO, placeName, plural, sourceUrl, type Opportunity, inTextOrder } from '@recurrsive/core';
import { store } from '../store.js';
import { decryptSecret, encryptSecret } from '../secret-box.js';
import { safeFetch } from '../security/outbound.js';
import { normalizeHost } from '../git-credentials.js';
import { opportunityLink } from '../dashboard-links.js';
import type { ProjectRecord } from '../project-records.js';
import { emit } from '../events/bus.js';
import { outcomeCounts, type Outcome } from '@recurrsive/opportunities';

const logger = createLogger({ context: { component: 'server:issues' } });

const TOKENS = 'issue_tokens';
const TRACKING = 'issue_tracking';
const LINKS = 'issue_links';

/** A repository on a GitHub host. */
export interface IssueRepository {
  host: string;
  owner: string;
  name: string;
  /** Where its pages are: `https://host` (the scheme it is cloned over). */
  web: string;
}

interface StoredToken {
  host: string;
  token: string; // encrypted
  /** The tracker's REST API, when not where the host's kind keeps it (an Enterprise install served at another path). */
  apiUrl?: string;
  createdAt: string;
  createdBy: string;
}

export interface IssueHost {
  host: string;
  apiUrl: string;
  createdAt: string;
  createdBy: string;
}

/** What is kept of a project's tracking: where its issues go, and the last call that failed. */
export interface IssueTracking {
  projectId: string;
  repository: IssueRepository;
  enabledAt: string;
  enabledBy: string;
  lastError: { at: string; message: string } | null;
  /** Whether the repository was public when its visibility was last read (enabling tracking, or opening a withheld kind of issue). */
  public: boolean;
}

/** The issue an opportunity is tracked in. */
export interface IssueLink {
  number: number;
  url: string;
  state: 'open' | 'closed';
  updatedAt: string;
}

/** An issue link as the API gives it. */
export function issueJson(link: IssueLink): { number: number; url: string; state: 'open' | 'closed'; updated_at: string } {
  return { number: link.number, url: link.url, state: link.state, updated_at: link.updatedAt };
}

/** Why tracking could not do what was asked, for the reply's `code`. */
export type IssueTrackingRefusal = 'NOT_A_GITHUB_REPOSITORY' | 'NO_TOKEN' | 'TOKEN_UNREADABLE' | 'TRACKER_REFUSED' | 'TRACKER_UNREACHABLE';

/**
 * A refusal with what to do about it, said to the person who asked. What the
 * tracker refused, or a tracker that cannot be reached, is a 422 like a clone
 * that fails: never a 502 or 504, which the proxies in front of a server
 * treat as their own and answer with their own page.
 */
export class IssueTrackingError extends Error {
  constructor(readonly statusCode: 400 | 409 | 422, message: string, readonly code: IssueTrackingRefusal) {
    super(message);
    this.name = 'IssueTrackingError';
  }
}

/**
 * The repository a project's git URL names, when it is on a GitHub host:
 * `https://github.com/owner/name(.git)`, `git@github.com:owner/name.git`, or
 * the same on a GitHub Enterprise host.
 */
export function issueRepositoryOf(url: string): IssueRepository | null {
  const m = /^(?:(https?):\/\/([^/@\s]+)\/|git@([^:\s]+):)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  const host = m ? normalizeHost(m[2] ?? m[3] ?? '') : null;
  return m && host ? { host, owner: m[4]!, name: m[5]!, web: `${m[1] ?? 'https'}://${host}` } : null;
}

/** Where a GitHub host keeps its REST API: api.github.com, or `/api/v3` on an Enterprise host. */
export function defaultApiUrl(host: string): string {
  return host === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`;
}

// ── Tokens ────────────────────────────────────────────────────────────────

export async function listIssueHosts(): Promise<IssueHost[]> {
  return (await store.all<StoredToken>(TOKENS))
    .map(({ host, apiUrl, createdAt, createdBy }) => ({ host, apiUrl: apiUrl ?? defaultApiUrl(host), createdAt, createdBy }))
    .sort((a, b) => inTextOrder(a.host, b.host));
}

export async function setIssueToken(host: string, token: string, by: string, apiUrl?: string): Promise<IssueHost> {
  const stored: StoredToken = { host, token: encryptSecret(token), ...(apiUrl ? { apiUrl: apiUrl.replace(/\/+$/, '') } : {}), createdAt: nowISO(), createdBy: by };
  await store.set<StoredToken>(TOKENS, host, stored);
  return { host, apiUrl: stored.apiUrl ?? defaultApiUrl(host), createdAt: stored.createdAt, createdBy: by };
}

export async function deleteIssueToken(host: string): Promise<boolean> {
  return store.delete(TOKENS, host);
}

async function tokenFor(host: string): Promise<{ token: string; apiUrl: string } | null> {
  const stored = await store.get<StoredToken>(TOKENS, host);
  if (!stored) return null;
  try {
    return { token: decryptSecret(stored.token), apiUrl: stored.apiUrl ?? defaultApiUrl(host) };
  } catch {
    throw new IssueTrackingError(409, `The token for ${host} cannot be read with this server's SECRETS_ENCRYPTION_KEY (it changed since the token was saved): save it again.`, 'TOKEN_UNREADABLE');
  }
}

// ── Calls ─────────────────────────────────────────────────────────────────

async function call(repo: IssueRepository, method: string, path: string, body?: unknown): Promise<unknown> {
  const access = await tokenFor(repo.host);
  if (!access) throw new IssueTrackingError(409, `No token for ${repo.host}: an admin saves one in the dashboard under Integrations, Issue tracking.`, 'NO_TOKEN');
  const res = await safeFetch(`${access.apiUrl}/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${access.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'recurrsive-server',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  }).catch((err: unknown) => {
    // Refused by the outbound guard, a name that does not resolve, a timeout: said as what it is
    throw new IssueTrackingError(422, `${repo.host}'s API (${access.apiUrl}) could not be reached: ${err instanceof Error ? err.message : String(err)}.`, 'TRACKER_UNREACHABLE');
  });
  const text = await res.text();
  if (!res.ok) {
    const said = (() => {
      try {
        const parsed: unknown = JSON.parse(text);
        return parsed && typeof parsed === 'object' && 'message' in parsed && typeof parsed.message === 'string' ? parsed.message : '';
      } catch {
        return '';
      }
    })();
    const why = res.status === 401 ? 'the token was refused (expired or revoked?)'
      : res.status === 403 || res.status === 404 ? `the token cannot reach ${repo.owner}/${repo.name}'s issues (it needs Issues: read and write on that repository)`
        : `HTTP ${res.status}`;
    throw new IssueTrackingError(422, `${repo.host} answered ${res.status}: ${why}${said ? ` (${said})` : ''}.`, 'TRACKER_REFUSED');
  }
  return text ? JSON.parse(text) : null;
}

// ── Tracking a project ────────────────────────────────────────────────────

export async function listTracking(): Promise<IssueTracking[]> {
  return store.all<IssueTracking>(TRACKING);
}

export async function trackingOf(projectId: string): Promise<IssueTracking | null> {
  return (await store.get<IssueTracking>(TRACKING, projectId)) ?? null;
}

/** What may not be read by anyone before it is fixed: never opened as an issue on a public repository. */
export function disclosedPrivately(category: string): boolean {
  return category === 'security' || category === 'privacy';
}

/** Whether anyone can read the repository's issues: `visibility` public, or, where a host does not say it, not `private`. */
async function isPublic(repo: IssueRepository): Promise<boolean> {
  const answer = await call(repo, 'GET', '');
  const visibility = answer && typeof answer === 'object' && 'visibility' in answer ? answer.visibility : undefined;
  if (typeof visibility === 'string') return visibility === 'public';
  return !(answer && typeof answer === 'object' && 'private' in answer && answer.private === true);
}

/** Turn tracking on for a project: its repository must be on a GitHub host with a token that can read it and its issues. */
export async function enableTracking(project: ProjectRecord, by: string): Promise<IssueTracking> {
  const repository = issueRepositoryOf(project.repository);
  if (!repository) throw new IssueTrackingError(400, `${project.name} is not a repository on a GitHub host (its address is ${project.repository}): only GitHub and GitHub Enterprise issues are supported.`, 'NOT_A_GITHUB_REPOSITORY');
  // The calls that need what tracking needs: reading the repository (its visibility) and its issues with the token
  const visible = await isPublic(repository);
  await call(repository, 'GET', '/issues?per_page=1&state=all');
  const before = await trackingOf(project.id);
  const tracking: IssueTracking = { projectId: project.id, repository, enabledAt: before?.enabledAt ?? nowISO(), enabledBy: before?.enabledBy ?? by, lastError: null, public: visible };
  await store.set<IssueTracking>(TRACKING, project.id, tracking);
  return tracking;
}

export async function disableTracking(projectId: string): Promise<boolean> {
  return store.delete(TRACKING, projectId);
}

/** A deleted project's tracking and the links to its issues go with it (the issues stay in the tracker, its own). */
export async function forgetProject(projectId: string): Promise<void> {
  await disableTracking(projectId);
  for (const id of (await linksOf(projectId)).keys()) await store.delete(LINKS, `${projectId}:${id}`);
}

/** Every issue a project's opportunities are tracked in, by opportunity id. */
export async function linksOf(projectId: string): Promise<Map<string, IssueLink>> {
  return (await linksByProject()).get(projectId) ?? new Map();
}

/** Every issue link, by project and then by opportunity id: read once. */
export async function linksByProject(): Promise<Map<string, Map<string, IssueLink>>> {
  const byProject = new Map<string, Map<string, IssueLink>>();
  for (const [key, link] of await store.entries<IssueLink>(LINKS)) {
    const at = key.indexOf(':');
    const projectId = key.slice(0, at);
    const links = byProject.get(projectId) ?? new Map<string, IssueLink>();
    links.set(key.slice(at + 1), link);
    byProject.set(projectId, links);
  }
  return byProject;
}

/** Taken on, and so tracked as an issue once its project is. */
export function isTakenOn(status: string): boolean {
  return status === 'accepted' || status === 'in_progress';
}

export async function linkOf(projectId: string, opportunityId: string): Promise<IssueLink | null> {
  return (await store.get<IssueLink>(LINKS, `${projectId}:${opportunityId}`)) ?? null;
}

// ── What an issue says ────────────────────────────────────────────────────

/** The issue's body: the problem, where it is (linked at the analyzed commit), the recommended fix, and how it closes. */
export function issueBody(project: ProjectRecord, repo: IssueRepository, opportunity: Opportunity, commit: string | undefined): string {
  const at = commit ?? 'HEAD';
  const page = { kind: 'github', web: `${repo.web}/${repo.owner}/${repo.name}` } as const;
  // A file the project does not have (the README a rule says is missing) is named and not linked: its page would be empty
  const places = opportunity.locations.slice(0, 25).map((l) => (opportunity.found_in?.[l.file] === '' ? `- \`${l.file}\`` : `- [\`${placeName(l)}\`](${sourceUrl(page, at, l)})`));
  const more = opportunity.locations.length - places.length;
  const link = opportunityLink(project.slug, opportunity.id);
  return [
    opportunity.problem.split('\n').map((s) => (s.startsWith('- ') ? s : `- ${s}`)).join('\n'),
    '',
    `**Where** (${plural(opportunity.locations.length, 'place')}${commit ? `, at ${commit.slice(0, 10)}` : ''})`,
    '',
    ...places,
    ...(more > 0 ? [`- and ${plural(more, 'more place')}`] : []),
    '',
    `**Recommended fix**: ${opportunity.recommendation}`,
    '',
    ...(opportunity.validation.check_yourself ? [`**${CHECK_YOURSELF}**: ${opportunity.validation.check_yourself}`, ''] : []),
    `Severity ${opportunity.severity}, ${opportunity.category.replace(/_/g, ' ')}, ${Math.round(opportunity.confidence * 100)}% confidence.${link ? ` [The opportunity in Recurrsive](${link}).` : ''}`,
    '',
    '---',
    '_Opened by Recurrsive because the opportunity was taken on. It is closed when an analysis verifies the fix (the rule no longer finds it), and reopened if it comes back. Closing it by hand does not change the opportunity._',
  ].join('\n');
}

// ── Keeping an issue true ─────────────────────────────────────────────────

const turns = new Map<string, Promise<void>>();

/**
 * One project's tracker calls, one at a time and in the order asked: two
 * status changes delivered together must not both find no issue and open
 * two. Each piece of work reads the record when its turn comes.
 */
function inTurn<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(projectId) ?? Promise.resolve()).then(work);
  const settled = next.then(() => undefined, () => undefined);
  turns.set(projectId, settled);
  void settled.then(() => {
    if (turns.get(projectId) === settled) turns.delete(projectId);
  });
  return next;
}

/** Keep where an opportunity's issue is and its state, and tell open pages it changed. */
async function saveLink(project: ProjectRecord, opportunityId: string, link: IssueLink): Promise<void> {
  await store.set<IssueLink>(LINKS, `${project.id}:${opportunityId}`, link);
  emit({ type: 'opportunity:issue', timestamp: nowISO(), data: { id: opportunityId, issue: issueJson(link) }, project: { id: project.id, name: project.name } });
}

/** Record a failed call on the project's tracking, so Settings says what went wrong; the work that caused it goes on. */
async function failed(tracking: IssueTracking, err: unknown): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  logger.warn(`Issue tracking for project ${tracking.projectId}: ${message}`);
  const now = await trackingOf(tracking.projectId);
  if (now) await store.set<IssueTracking>(TRACKING, tracking.projectId, { ...now, lastError: { at: nowISO(), message } });
}

/** A call that worked: a failure kept from before is no longer what Settings says. */
async function succeeded(tracking: IssueTracking): Promise<void> {
  if (!tracking.lastError) return;
  const now = await trackingOf(tracking.projectId);
  if (now) await store.set<IssueTracking>(TRACKING, tracking.projectId, { ...now, lastError: null });
}

async function comment(repo: IssueRepository, number: number, text: string): Promise<void> {
  await call(repo, 'POST', `/issues/${number}/comments`, { body: text });
}

async function setState(repo: IssueRepository, link: IssueLink, state: 'open' | 'closed', reason?: 'completed' | 'not_planned' | 'reopened'): Promise<IssueLink> {
  await call(repo, 'PATCH', `/issues/${link.number}`, { state, ...(reason ? { state_reason: reason } : {}) });
  return { ...link, state, updatedAt: nowISO() };
}

/**
 * Open the opportunity's issue, the one place an issue is created: a kind
 * that must be disclosed privately is withheld when the repository is public
 * now (read at this moment, and kept on the project so the page says so).
 * Returns whether it was opened.
 */
async function openIssue(project: ProjectRecord, repo: IssueRepository, opportunity: Opportunity, commit: string | undefined): Promise<boolean> {
  if (disclosedPrivately(opportunity.category)) {
    const visible = await isPublic(repo);
    const tracking = await trackingOf(project.id);
    if (tracking && tracking.public !== visible) await store.set<IssueTracking>(TRACKING, project.id, { ...tracking, public: visible });
    if (visible) return false;
  }
  const created = await call(repo, 'POST', '/issues', { title: opportunity.title, body: issueBody(project, repo, opportunity, commit) });
  const number = created && typeof created === 'object' && 'number' in created && typeof created.number === 'number' ? created.number : null;
  const url = created && typeof created === 'object' && 'html_url' in created && typeof created.html_url === 'string' ? created.html_url : null;
  if (number === null || url === null) throw new IssueTrackingError(422, `${repo.host} created an issue but did not say its number.`, 'TRACKER_REFUSED');
  await saveLink(project, opportunity.id, { number, url, state: 'open', updatedAt: nowISO() });
  return true;
}

/** What an opportunity's issue needs so that it says what the record says. */
type IssueStep = 'open' | 'reopen' | 'close-not-planned' | 'close-completed' | 'close-undone';

/**
 * The one rule of what an issue mirrors: taken on is open, set aside is
 * closed as not planned, verified is closed as completed. A proposed
 * opportunity's issue is left as it is (a regression reopens it on its own).
 */
export function issueStep(status: string, link: IssueLink | null): IssueStep | null {
  if (isTakenOn(status)) return !link ? 'open' : link.state === 'closed' ? 'reopen' : null;
  if (!link || link.state !== 'open') return null;
  if (status === 'rejected' || status === 'archived') return 'close-not-planned';
  if (status === 'validated') return 'close-completed';
  return null;
}

/** Take one step on the tracker; false when nothing was changed (an issue withheld from a public repository). */
async function takeStep(step: IssueStep, project: ProjectRecord, repo: IssueRepository, opportunity: Opportunity, link: IssueLink | null, commit: string | undefined): Promise<boolean> {
  if (step === 'open' || !link) return openIssue(project, repo, opportunity, commit);
  const reason = opportunity.decision_reason;
  const text = step === 'reopen' ? `Taken on again in Recurrsive (${opportunity.status.replace('_', ' ')}).`
    : step === 'close-undone' ? 'The decision to take it on was undone in Recurrsive.'
    : step === 'close-not-planned' ? `Set aside in Recurrsive (${opportunity.status})${reason ? `: ${reason}` : ''}.`
      : `Verified in Recurrsive: an analysis no longer finds it.${toCheck(opportunity)}`;
  await comment(repo, link.number, text);
  const next = step === 'reopen' ? await setState(repo, link, 'open', 'reopened') : await setState(repo, link, 'closed', step === 'close-completed' ? 'completed' : 'not_planned');
  await saveLink(project, opportunity.id, next);
  return true;
}

/**
 * How far a project's tracker is from its record: the issues to open or
 * reopen, to close, and those withheld (a kind disclosed privately, while the
 * repository is public or its visibility has not been read yet).
 */
export function trackerGap(links: ReadonlyMap<string, IssueLink>, opportunities: readonly Opportunity[], repositoryPublic: boolean | null): { open: number; close: number; withheld: number } {
  let open = 0;
  let close = 0;
  let withheld = 0;
  for (const o of opportunities) {
    const step = issueStep(o.status, links.get(o.id) ?? null);
    if (step === 'open' && disclosedPrivately(o.category) && repositoryPublic !== false) withheld++;
    else if (step === 'open' || step === 'reopen') open++;
    else if (step) close++;
  }
  return { open, close, withheld };
}

/**
 * Bring a tracked project's tracker up to its record, by the same rule as a
 * status change (`issueStep`): what was decided while tracking was off, or
 * before it was turned on, is said in the tracker now, the highest ranked
 * first. It stops at the first call that fails, keeps why on the project,
 * and says how many issues it changed; asking again does the rest, never
 * opening a second issue for one opportunity.
 */
export function syncTracking(project: ProjectRecord, opportunities: () => readonly Opportunity[], commit: string | undefined): Promise<{ changed: number; error: string | null }> {
  return inTurn(project.id, () => syncNow(project, opportunities(), commit));
}

async function syncNow(project: ProjectRecord, opportunities: readonly Opportunity[], commit: string | undefined): Promise<{ changed: number; error: string | null }> {
  const tracking = await trackingOf(project.id);
  if (!tracking) return { changed: 0, error: null };
  const links = await linksOf(project.id);
  let changed = 0;
  try {
    for (const opportunity of opportunities) {
      const link = links.get(opportunity.id) ?? null;
      const step = issueStep(opportunity.status, link);
      if (!step) continue;
      if (await takeStep(step, project, tracking.repository, opportunity, link, commit)) changed++;
    }
    await succeeded(tracking);
    return { changed, error: null };
  } catch (err) {
    await failed(tracking, err);
    return { changed, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * An opportunity's status changed: its issue is brought to what the record
 * says when its turn comes (`issueStep`). When a decision was `undone` (made
 * at that time), the issue it opened is closed; one open since before stays.
 */
export function onStatusChange(project: ProjectRecord, current: () => Opportunity | undefined, commit: string | undefined, undone?: string): Promise<void> {
  return inTurn(project.id, async () => {
    const tracking = await trackingOf(project.id);
    const opportunity = current();
    if (!tracking || !opportunity) return;
    try {
      const link = await linkOf(project.id, opportunity.id);
      const openedByIt = undone !== undefined && link?.state === 'open' && link.updatedAt >= undone && opportunity.status === 'proposed';
      const step = openedByIt ? 'close-undone' : issueStep(opportunity.status, link);
      if (!step) return;
      await takeStep(step, project, tracking.repository, opportunity, link, commit);
      await succeeded(tracking);
    } catch (err) {
      await failed(tracking, err);
    }
  });
}

/** What no analysis could see of a verified fix, after what is said of it; nothing where nothing stays. */
const toCheck = (opportunity: Pick<Opportunity, 'validation'> | undefined): string =>
  (opportunity?.validation.check_yourself ? `\n\n**${CHECK_YOURSELF}**: ${opportunity.validation.check_yourself}` : '');

/** An outcome as an issue is told of it. */
type Recorded = Pick<Outcome, 'opportunityId' | 'kind' | 'before' | 'after' | 'suppressed' | 'cause'>;

/**
 * What an analysis recorded of a tracked opportunity: a verified fix closed, a regression reopened, and every
 * count that moved commented (progress, more occurrences, or a count that shows no change to the code, with why).
 */
export function onOutcome(project: ProjectRecord, outcome: Recorded, commit: string | undefined, opportunity?: Pick<Opportunity, 'validation'>): Promise<void> {
  return inTurn(project.id, () => outcomeNow(project, outcome, commit, opportunity));
}

async function outcomeNow(project: ProjectRecord, outcome: Recorded, commit: string | undefined, opportunity: Pick<Opportunity, 'validation'> | undefined): Promise<void> {
  const tracking = await trackingOf(project.id);
  const link = tracking ? await linkOf(project.id, outcome.opportunityId) : null;
  if (!tracking || !link) return;
  const at = commit ? ` (analysis of ${commit.slice(0, 10)})` : '';
  // The counts as every surface says them: what was fixed is told apart from what a suppression took out
  const counts = outcomeCounts(outcome);
  try {
    const repo = tracking.repository;
    if (outcome.kind === 'progress') {
      await comment(repo, link.number, `Progress${at}: ${counts}.`);
    } else if (outcome.kind === 'grown') {
      await comment(repo, link.number, `More occurrences${at}: ${counts}.`);
    } else if (outcome.kind === 'recounted') {
      await comment(repo, link.number, `Counted differently${at}: ${counts}. This shows no change to the code.`);
    } else if (outcome.kind === 'validated' && link.state === 'open') {
      await comment(repo, link.number, `Verified${at}: ${counts}. The rule no longer finds it.${toCheck(opportunity)}`);
      await saveLink(project, outcome.opportunityId, await setState(repo, link, 'closed', 'completed'));
    } else if (outcome.kind === 'regressed') {
      await comment(repo, link.number, `Regressed${at}: ${counts}. The rule finds it again.`);
      if (link.state === 'closed') await saveLink(project, outcome.opportunityId, await setState(repo, link, 'open', 'reopened'));
    } else {
      return;
    }
    await succeeded(tracking);
  } catch (err) {
    await failed(tracking, err);
  }
}
