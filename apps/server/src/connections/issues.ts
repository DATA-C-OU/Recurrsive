/**
 * An opportunity tracked as an issue where a team tracks its work: in its
 * repository's own tracker (GitHub, GitLab) or in another (Jira, Linear), so
 * the team works it where it works everything else while the product keeps
 * the issue true:
 *
 *   accepted or put in progress → the issue is opened (once)
 *   progress on the next analysis → a comment with the counts
 *   verified by the next analysis → a comment with the evidence, then closed as completed
 *   regressed                    → reopened, with the counts
 *   rejected or archived         → closed as not planned, with the decision's reason
 *   the decision that opened it undone → closed as not planned, saying so
 *
 * A security or privacy opportunity is never opened where anyone could read
 * how to exploit it before it is fixed: whether the place is public is read
 * when such an issue would be opened. It is opened for the team alone where
 * the system can do that (GitLab's confidential issues); else it is counted
 * as withheld (report it privately, as a security advisory).
 *
 * The product's record stays the truth and the issue mirrors it: an issue
 * closed by hand does not change the opportunity. A project is tracked once an
 * admin turns it on, as the account its tracker's host has (accounts.ts); a
 * call that fails is kept on the project's record with why, and the work that
 * caused it goes on. Where a project's issues go can change; each that was
 * opened is kept true where it is.
 */

import { PRODUCT, CHECK_YOURSELF, createLogger, nowISO, placeName, plural, sourceUrl, type Opportunity } from '#core';
import { store } from '../store.js';
import { askAbout, listAccounts, pagesOf, repositoryAt, WHERE } from './accounts.js';
import { ConnectionError } from './refusals.js';
import type { Place, Settled, Tracker } from './system.js';
import { systemOf } from './systems.js';
import { code, link, strong, theirs, type Line, type Words } from './words.js';
import { opportunityLink } from '../dashboard-links.js';
import type { ProjectRecord } from '../project-records.js';
import { emit } from '../events/bus.js';
import { outcomeCounts, type Outcome } from '#opportunities';

const logger = createLogger({ context: { component: 'server:issues' } });

const TRACKING = 'issue_tracking';
const LINKS = 'issue_links';

/** What is kept of a project's tracking: where its issues go, and the last call that failed. */
export interface IssueTracking {
  projectId: string;
  place: Place;
  enabledAt: string;
  enabledBy: string;
  lastError: { at: string; message: string } | null;
  /** Whether anyone could read the place when that was last asked (enabling tracking, or opening an issue that must not be read by all). */
  public: boolean;
}

/** The issue an opportunity is tracked in. */
export interface IssueLink {
  /** Where it was opened: the project's issues may go elsewhere since. */
  place: Place;
  /** What its system is asked for it by, and what people call it: `#12`, `SHOP-12`. */
  id: string;
  label: string;
  url: string;
  state: 'open' | 'closed';
  updatedAt: string;
}

/** An issue link as the API gives it. */
export function issueJson({ place, label, url, state, updatedAt }: IssueLink): { label: string; system: string; url: string; state: 'open' | 'closed'; updated_at: string } {
  return { label, system: systemOf(place.system).name, url, state, updated_at: updatedAt };
}

/** What may not be read by anyone before it is fixed: neither an issue nor a pull request of it is opened where anyone reads it. */
export const disclosedPrivately = (category: string): boolean => category === 'security' || category === 'privacy';

/** How a place's system tracks work. @throws {ConnectionError} for one that does not. */
function trackerOf({ system, name }: Place): Tracker {
  const { issues, name: called } = systemOf(system);
  if (!issues) throw new ConnectionError(400, `${called} keeps no issues of ${name}: choose where they go under ${WHERE}.`, 'NOT_CONNECTABLE');
  return issues;
}

// ── Tracking a project ────────────────────────────────────────────────────

export async function listTracking(): Promise<IssueTracking[]> {
  return store.all<IssueTracking>(TRACKING);
}

export async function trackingOf(projectId: string): Promise<IssueTracking | null> {
  return (await store.get<IssueTracking>(TRACKING, projectId)) ?? null;
}

/** Where the work of a repository is tracked in its own system. */
export const trackedWith = (repository: Place): Place => ({ ...repository, ...systemOf(repository.system).issues?.ofRepository?.(repository) });

/** Where a project's issues would go: the place chosen, or, where none is, its repository's own tracker. */
async function placeFor(project: ProjectRecord, chosen: Pick<Place, 'system' | 'host' | 'at'> | undefined): Promise<Place> {
  if (!chosen) {
    const place = repositoryAt(project.repository, await listAccounts());
    if (!place) throw new ConnectionError(400, `${project.name} is at ${project.repository}, which is no repository on a system connected here. Connect its host, or choose where its issues go, under ${WHERE}.`, 'NOT_CONNECTABLE');
    return trackedWith(place);
  }
  const place = { ...chosen, name: chosen.at };
  const { places } = trackerOf(place);
  const known = places ? (await places(await askAbout(place, 'issues'))).find((p) => p.at === chosen.at) : place;
  if (!known) throw new ConnectionError(422, `The account at ${chosen.host} reaches nothing called "${chosen.at}" there.`, 'CONNECTION_REFUSED');
  return { ...chosen, name: known.name };
}

/** Turn tracking on for a project, or send its issues elsewhere from now on: the place has to be reached by the account its host has. */
export async function enableTracking(project: ProjectRecord, by: string, chosen?: Pick<Place, 'system' | 'host' | 'at'>): Promise<IssueTracking> {
  const before = await trackingOf(project.id);
  const place = before && !chosen ? before.place : await placeFor(project, chosen);
  const { public: visible } = await trackerOf(place).look(await askAbout(place, 'issues'), place);
  const tracking: IssueTracking = { projectId: project.id, place, enabledAt: before?.enabledAt ?? nowISO(), enabledBy: before?.enabledBy ?? by, lastError: null, public: visible };
  await store.set<IssueTracking>(TRACKING, project.id, tracking);
  return tracking;
}

export async function disableTracking(projectId: string): Promise<boolean> {
  return store.delete(TRACKING, projectId);
}

/** A deleted project's tracking and the links to its issues go with it (the issues stay in the tracker, its own). */
export async function forgetIssuesOf(projectId: string): Promise<void> {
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

/** What the issue says: the problem, where it is (linked at the analyzed commit), the recommended fix, and how it closes. */
export function issueWords(project: ProjectRecord, place: Place | null, opportunity: Opportunity, commit: string | undefined): Words {
  const at = commit ?? 'HEAD';
  const pages = pagesOf(project.repository, place);
  // A file the project does not have (the README a rule says is missing) is named and not linked: its page would be empty
  const places = opportunity.locations.slice(0, 25).map((l): Line => [opportunity.found_in?.[l.file] === '' ? code(l.file) : code(placeName(l), pages ? sourceUrl(pages, at, l) : undefined)]);
  const more = opportunity.locations.length - places.length;
  const page = opportunityLink(project.slug, opportunity.id);
  return [
    { points: opportunity.problem.split('\n').filter((said) => said.trim() !== '').map((said): Line => [said.replace(/^- /, '')]) },
    [strong('Where'), ` (${plural(opportunity.locations.length, 'place')}${commit ? `, at ${commit.slice(0, 10)}` : ''})`],
    { points: [...places, ...(more > 0 ? [[`and ${plural(more, 'more place')}`]] : [])] },
    [strong('Recommended fix'), `: ${opportunity.recommendation}`],
    ...toCheck(opportunity),
    [`Severity ${opportunity.severity}, ${opportunity.category.replace(/_/g, ' ')}, ${Math.round(opportunity.confidence * 100)}% confidence.`, ...(page ? [' ', link(`The opportunity in ${PRODUCT.name}`, page), '.'] : [])],
    { aside: [`Opened by ${PRODUCT.name} because the opportunity was taken on. It is closed when an analysis verifies the fix (the rule no longer finds it), and reopened if it comes back. Closing it by hand does not change the opportunity.`] },
  ];
}

/** What no analysis could see of a verified fix; nothing where nothing stays. */
const toCheck = (opportunity: Pick<Opportunity, 'validation'> | undefined): Line[] =>
  (opportunity?.validation.check_yourself ? [[strong(CHECK_YOURSELF), `: ${opportunity.validation.check_yourself}`]] : []);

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

async function comment({ place, id }: IssueLink, words: Words): Promise<void> {
  await trackerOf(place).say(await askAbout(place, 'issues'), place, id, words);
}

async function settle(link: IssueLink, to: Settled): Promise<IssueLink> {
  await trackerOf(link.place).settle(await askAbout(link.place, 'issues'), link.place, link.id, to);
  return { ...link, state: to === 'open' ? 'open' : 'closed', updatedAt: nowISO() };
}

/**
 * Open the opportunity's issue, the one place an issue is created: a kind
 * that must be disclosed privately is opened for the team alone, or withheld
 * where the system cannot do that, when anyone reads the place now (asked at
 * this moment, and kept on the project so the page says so). Returns whether
 * it was opened.
 */
async function openIssue(project: ProjectRecord, place: Place, opportunity: Opportunity, commit: string | undefined): Promise<boolean> {
  const [tracker, ask] = [trackerOf(place), await askAbout(place, 'issues')];
  let isPrivate = false;
  if (disclosedPrivately(opportunity.category)) {
    const { public: visible } = await tracker.look(ask, place);
    const tracking = await trackingOf(project.id);
    if (tracking && tracking.public !== visible) await store.set<IssueTracking>(TRACKING, project.id, { ...tracking, public: visible });
    if (visible && !tracker.keepsPrivate) return false;
    isPrivate = visible;
  }
  const opened = await tracker.open(ask, place, { title: opportunity.title, words: issueWords(project, repositoryAt(project.repository, await listAccounts()), opportunity, commit), isPrivate });
  await saveLink(project, opportunity.id, { place, ...opened, state: 'open', updatedAt: nowISO() });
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
async function takeStep(step: IssueStep, project: ProjectRecord, place: Place, opportunity: Opportunity, link: IssueLink | null, commit: string | undefined): Promise<boolean> {
  if (step === 'open' || !link) return openIssue(project, place, opportunity, commit);
  const reason = opportunity.decision_reason;
  await comment(link, step === 'reopen' ? [[`Taken on again in ${PRODUCT.name} (${opportunity.status.replace('_', ' ')}).`]]
    : step === 'close-undone' ? [[`The decision to take it on was undone in ${PRODUCT.name}.`]]
      : step === 'close-not-planned' ? [[`Set aside in ${PRODUCT.name} (${opportunity.status})${reason ? ': ' : '.'}`, ...(reason ? [...theirs(reason), '.'] : [])]]
        : [[`Verified in ${PRODUCT.name}: an analysis no longer finds it.`], ...toCheck(opportunity)]);
  const next = await settle(link, step === 'reopen' ? 'open' : step === 'close-completed' ? 'completed' : 'not_planned');
  await saveLink(project, opportunity.id, next);
  return true;
}

/**
 * How far a project's tracker is from its record: the issues to open or
 * reopen, to close, and those withheld (a kind disclosed privately, while
 * anyone reads the place or that has not been asked yet, in a system that
 * opens no issue for the team alone).
 */
export function trackerGap(links: ReadonlyMap<string, IssueLink>, opportunities: ReadonlyArray<Pick<Opportunity, 'id' | 'status' | 'category'>>, { isPublic, keepsPrivate }: { isPublic: boolean | null; keepsPrivate: boolean }): { open: number; close: number; withheld: number } {
  let open = 0;
  let close = 0;
  let withheld = 0;
  for (const o of opportunities) {
    const step = issueStep(o.status, links.get(o.id) ?? null);
    if (step === 'open' && disclosedPrivately(o.category) && isPublic !== false && !keepsPrivate) withheld++;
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
      if (await takeStep(step, project, tracking.place, opportunity, link, commit)) changed++;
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
      await takeStep(step, project, tracking.place, opportunity, link, commit);
      await succeeded(tracking);
    } catch (err) {
      await failed(tracking, err);
    }
  });
}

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
    if (outcome.kind === 'progress') {
      await comment(link, [[`Progress${at}: ${counts}.`]]);
    } else if (outcome.kind === 'grown') {
      await comment(link, [[`More occurrences${at}: ${counts}.`]]);
    } else if (outcome.kind === 'recounted') {
      await comment(link, [[`Counted differently${at}: ${counts}. This shows no change to the code.`]]);
    } else if (outcome.kind === 'validated' && link.state === 'open') {
      await comment(link, [[`Verified${at}: ${counts}. The rule no longer finds it.`], ...toCheck(opportunity)]);
      await saveLink(project, outcome.opportunityId, await settle(link, 'completed'));
    } else if (outcome.kind === 'regressed') {
      await comment(link, [[`Regressed${at}: ${counts}. The rule finds it again.`]]);
      if (link.state === 'closed') await saveLink(project, outcome.opportunityId, await settle(link, 'open'));
    } else {
      return;
    }
    await succeeded(tracking);
  } catch (err) {
    await failed(tracking, err);
  }
}
