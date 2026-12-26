/**
 * @module @recurrsive/server/staying-current
 *
 * A project stays current by itself. What its pages show is what its latest
 * analysis found, and that is out of date once its code has moved, once
 * another version of Recurrsive runs here, or once a day has passed over an
 * answer that changes without the code (known vulnerabilities). The server
 * looks at each project every quarter of an hour, at any git host and with
 * nothing to set up there, and analyzes again what is out of date.
 *
 * It is work nobody asked for, so it takes little and stands behind what
 * somebody did ask for: an analysis starts by itself only when none runs or
 * waits, one at a time; and a project rests after each in proportion to what
 * it took, so that a large repository that moves all day is not cloned all
 * day. Where a model explains analyses, those the server starts ask it once a
 * day for a project at most: what it wrote of unchanged code stays, and
 * whoever wants more asks for it. A failure is said on the project, and what failed is not tried again
 * for a day unless its code moves.
 *
 * An admin turns it off for the server or for one project. A push that
 * GitHub announces (push-hook.ts) is analyzed at once, as before.
 */

import { createLogger, nowISO, plural } from '@recurrsive/core';
import { engineVersion } from '@recurrsive/engine';
import { getAnalysisSettings } from './analysis-settings.js';
import { inBackground } from './background.js';
import { STOPPED } from './boot-recovery.js';
import { headOf } from './checkout.js';
import { HttpError } from './http-error.js';
import { LOOKS, staysCurrent, type KeptLook, type Look, type OutOfDate, type Remembered } from './project-looks.js';
import type { ProjectRecord } from './project-records.js';
import { projects } from './project-states.js';
import { store } from './store.js';

const logger = createLogger({ context: { component: 'server:staying-current' } });

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How often each project is looked at. */
export const LOOK_EVERY_MINUTES = 15;
const LOOK_EVERY_MS = LOOK_EVERY_MINUTES * MINUTE;
/** From the server's start to its first look: what a release got wrong, and who wants this off, comes first. */
const FIRST_LOOK_MS = 10 * MINUTE;
/** A project rests this many times as long as its latest analysis took, fetched and all: one analyzed by itself takes a twentieth of the time at most. */
const REST_TIMES = 19;

const WHY: Readonly<Record<OutOfDate, string>> = {
  moved: 'its code had moved',
  upgraded: 'a different version of Recurrsive had analyzed it',
  answers: 'what it asks about known vulnerabilities was a day old',
};

/** A project's repository as it is now: the commit an analysis would read, or why that is not known. */
async function headNow(project: ProjectRecord): Promise<{ commit: string | null } | { unreachable: string }> {
  try {
    return { commit: await headOf(project.repository, project.branch ?? null) };
  } catch (err) {
    return { unreachable: err instanceof Error ? err.message : String(err) };
  }
}

/** Why a project is out of date, at this commit and moment; null when it is not. */
function outOfDate(project: ProjectRecord, commit: string | null, now: number): OutOfDate | null {
  if (commit !== null && commit !== project.commit) return 'moved';
  if (project.engineVersion !== engineVersion()) return 'upgraded';
  return project.asksOutside && now - Date.parse(project.lastAnalysis!) >= DAY ? 'answers' : null;
}

/** When a project has rested from its latest analysis, one that failed included. */
function restedAt(project: ProjectRecord, { tookMs = 0, failed }: Remembered): number {
  return Math.max(Date.parse(project.lastAnalysis!), failed?.at ?? 0) + Math.min(DAY, Math.max(LOOK_EVERY_MS, REST_TIMES * tookMs));
}

/** What a look saw, before it is given its moment. */
interface Seen { look: Omit<Look, 'at'>; remembered: Remembered }

/** Analyze a project again; null when it went well, or why it did not. */
async function analysisOf(project: ProjectRecord, explained: boolean): Promise<string | null> {
  try {
    const started = await projects.start({ project: project.id, trigger: 'current', ...(explained ? {} : { includeReasoning: false }) });
    await started.done;
    const status = started.state.getAnalysisStatus();
    // The server's own end is no fault of the project's: it is looked at again when the server is back, not in a day
    if (status.error === STOPPED) throw new HttpError(503, 'The server is stopping.', 'SERVER_STOPPING');
    return status.phase === 'error' ? status.error ?? 'the analysis failed' : null;
  } catch (err) {
    // The server is closing, or a line of analyses filled up meanwhile: nothing was tried
    if (!(err instanceof HttpError) || err.statusCode === 429 || err.statusCode === 503) throw err;
    return err.message;
  }
}

/** Analyze an out-of-date project again, and say how it ended. */
async function analyzeAgain(project: ProjectRecord, why: OutOfDate, of: string, { explainedAt = 0 }: Remembered, now: number): Promise<Seen> {
  const began = Date.now();
  const explained = now - explainedAt >= DAY;
  const error = await analysisOf(project, explained);
  const remembered: Remembered = { tookMs: Date.now() - began, explainedAt: explained ? now : explainedAt };
  if (error === null) return { look: { found: 'analyzed', why, says: `Analyzed again, because ${WHY[why]}.` }, remembered };
  const says = `It was analyzed again, because ${WHY[why]}, and that failed: ${error.replace(/\.$/, '')}. It is tried again when its code moves, or in a day.`;
  const look = { found: 'failed', why, says } as const;
  return { look, remembered: { ...remembered, failed: { of, at: now, look } } };
}

/** Look at one project, and analyze it again when it is out of date and has rested. */
async function lookAt(project: ProjectRecord, remembered: Remembered, now: number): Promise<Seen> {
  const head = await headNow(project);
  if ('unreachable' in head) return { look: { found: 'unreachable', why: null, says: `Its repository could not be looked at: ${head.unreachable}` }, remembered };
  const why = outOfDate(project, head.commit, now);
  if (why === null) return { look: { found: 'current', why, says: head.commit === null ? 'Nothing has changed since it was analyzed.' : 'Its code is as it was analyzed.' }, remembered };
  const of = `${head.commit ?? ''}@${engineVersion()}`;
  if (remembered.failed?.of === of && now - remembered.failed.at < DAY) return { look: remembered.failed.look, remembered };
  const rested = restedAt(project, remembered);
  if (now < rested) {
    const minutes = plural(Math.ceil((rested - now) / MINUTE), 'minute');
    return { look: { found: 'resting', why, says: `It is out of date, because ${WHY[why]}. It is analyzed again in ${minutes}: after each analysis a project rests, the longer the more it took.` }, remembered };
  }
  return analyzeAgain(project, why, of, remembered, now);
}

/** When it is a project's turn again: a quarter of an hour after the last look, or as soon as it has rested, which is when it was said to be analyzed. */
function nextLookAt(project: ProjectRecord, { look, remembered }: KeptLook): number {
  const next = Date.parse(look.at) + LOOK_EVERY_MS;
  return look.found === 'resting' ? Math.min(next, restedAt(project, remembered)) : next;
}

let looking = false;

/**
 * Look at every project whose turn it is, one after the other, for as long
 * as nobody's analysis runs or waits. Returns the ids of those looked at.
 */
export async function lookAtProjects(now = Date.now()): Promise<string[]> {
  if (looking) return [];
  looking = true;
  const seen: string[] = [];
  try {
    const looks = new Map(await store.entries<KeptLook>(LOOKS));
    for (const { id } of await store.all<ProjectRecord>('projects')) {
      if (projects.runningAnalysis() || projects.queued() > 0) break;
      // As it is now: an analysis of the one before took its time
      const [project, settings] = await Promise.all([store.get<ProjectRecord>('projects', id), getAnalysisSettings()]);
      const before = looks.get(id);
      // A first analysis is somebody's to ask for
      if (!project?.lastAnalysis || !staysCurrent(project, settings)) continue;
      if (before && now < nextLookAt(project, before)) continue;
      const { look, remembered } = await lookAt(project, before?.remembered ?? {}, now);
      // Deleted while it was looked at: nothing is kept of it
      if (!(await store.get('projects', id))) continue;
      await store.set<KeptLook>(LOOKS, id, { look: { ...look, at: nowISO() }, remembered });
      seen.push(id);
      if (look.found === 'analyzed') logger.info(`${project.name}: ${look.says}`);
      // Said once, not at every look
      else if ((look.found === 'failed' || look.found === 'unreachable') && look.says !== before?.look.says) logger.warn(`${project.name}: ${look.says}`);
    }
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    logger.info(`Stopped looking at projects: ${err.message}`);
  } finally {
    looking = false;
  }
  return seen;
}

/** Look at the projects from now on, whoever's turn it is, every minute. Returns what stops it. */
export function keepProjectsCurrent(): () => void {
  let every: ReturnType<typeof setInterval> | undefined;
  const first = setTimeout(() => {
    every = setInterval(() => void inBackground('Looking at the projects', () => lookAtProjects()), MINUTE);
    every.unref();
  }, FIRST_LOOK_MS);
  first.unref();
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}
