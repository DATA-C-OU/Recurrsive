/**
 * @module @recurrsive/server/boot-recovery
 *
 * What a restart interrupted, said as it is, and what waited, asked for
 * again. Background work (an analysis, a
 * schedule's run, the analyses a push queued) lives in this
 * process: when the process stops mid-run, the stored record would otherwise
 * say "generating", "running" or "queued" for ever, and the analysis would
 * leave no trace in its project's history. A closing server records its own
 * (index.ts, preClose); what a process could not record (a crash, a kill, a
 * model call still waiting) is closed here: the analysis that was running
 * (recorded when it started, `RUNNING_ANALYSES`) in its project's history as
 * failed with the reason, the other records as failed with the reason. Each
 * record names the process that runs it, and is closed only once that
 * process's lease has lapsed (instance.ts): a rollout boots the new server
 * while the old one still runs. An analysis that waited for its turn, and
 * one a closing server stopped, are asked for again (`ProjectStates.askAgain`);
 * one that was running when the process died is not: it may be what ended it. At boot, and again as the lease of another
 * process sharing the store lapses. Clones left behind by an analysis that
 * never finished are removed (an analysis removes its clone when it ends),
 * and sessions that ended more than a day ago are pruned (as every hour while
 * the server runs).
 */

import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createLogger, generateId, nowISO, plural } from '@recurrsive/core';
import { store } from './store.js';
import { cloneRoot } from './security/paths.js';
import { projects, RUNNING_ANALYSES, type RunningAnalysis } from './project-states.js';
import { keptRuns, ledgerPerProject } from './run-history.js';
import type { AnalysisHistoryEntry, FailedRun } from './state.js';
import { closeQueuedDeliveries } from './push-hook.js';
import { analysedPathOfProject, type ProjectRecord } from './project-records.js';
import { pruneLinks } from './middleware/links.js';
import { pruneEndedSessions } from './middleware/sessions.js';
import { liveInstances } from './instance.js';
import { refreshStandings } from './standings.js';
import { webhooksAsKeptNow } from './deliveries/webhooks.js';
import { closeInterruptedFixes } from './fixes.js';

const logger = createLogger({ context: { component: 'server:boot-recovery' } });

/** Why the analysis running when the server closed ended: it is asked for again when the server is back. */
export const STOPPED = 'Interrupted: the server stopped while this was running.';
/** Why work ended that a stopped process left open, said at the next boot: nothing asks for it again. */
export const INTERRUPTED = `${STOPPED} Run it again.`;

/** A clone younger than this may belong to another server process sharing the directory: left alone. */
const STALE_CLONE_MS = 60 * 60_000;

/** Whether a server process that is still running (its lease held) owns the work: then it is not closed. */
type Running = (instance: string | undefined) => boolean;

interface RunRecord { id: string; status: string; completedAt: string | null; error: string | null; instance?: string }
export interface RecoveryReport {
  /** Analyses closed in their project's history as interrupted. */
  analyses: number;
  /** Analyses that waited for their turn, asked for again. */
  askedAgain: number;
  scheduleRuns: number;
  /** Push deliveries whose analyses were queued or running. */
  deliveries: number;
  /** Fixes that were being written. */
  fixes: number;
  clones: number;
  duplicateCaches: number;
  /** Sessions that ended more than a day ago, pruned. */
  sessions: number;
  /** Links that ran out a month ago, forgotten. */
  links: number;
}

/** Whether a project is recorded for the analyzed path (an analysis records it once its clone is done). */
async function projectExists(analysedPath: string): Promise<boolean> {
  return (await store.all<ProjectRecord>('projects')).some((p) => analysedPathOfProject(p) === analysedPath);
}

/** The project's record says that its latest analysis was interrupted, as it says of one that failed while the server ran. */
async function failedOnProject(analysedPath: string, at: string): Promise<void> {
  const project = (await store.all<ProjectRecord>('projects')).find((p) => analysedPathOfProject(p) === analysedPath);
  if (project) await store.set<ProjectRecord>('projects', project.id, { ...project, lastFailure: { at, error: INTERRUPTED } });
}

/**
 * What nothing reads any more: batches of analyses, a second list of what the
 * queue lists; the messages posted to Slack by a mechanism of its own, before
 * a channel was a webhook; and invitations as they were before one kind of
 * link let people in (one that was pending is made again by an admin).
 */
async function removeRetired(): Promise<void> {
  for (const [id] of await store.entries('batches')) await store.delete('batches', id);
  for (const [id] of await store.entries('notifications')) await store.delete('notifications', id);
  for (const [id] of await store.entries('invites')) await store.delete('invites', id);
}

/**
 * The analysis that was running: a failed run in its project's history, unless the run was recorded
 * before the process stopped (it stopped between recording the run and clearing this).
 */
async function closeInterruptedAnalyses(now: number, at: string, runs: Running): Promise<number> {
  let closed = 0;
  for (const [key, running] of await store.entries<RunningAnalysis>(RUNNING_ANALYSES)) {
    if (runs(running.instance)) continue;
    const history = (await store.get<AnalysisHistoryEntry[]>('analysis_history', running.analysedPath)) ?? [];
    const started = Date.parse(running.startedAt);
    // A first analysis interrupted before its project was recorded (mid-clone) has no project to show it: nothing to write
    const hasProject = await projectExists(running.analysedPath);
    if (!hasProject) logger.warn(`An analysis of ${running.name} was interrupted before its project was recorded; nothing to close`);
    if (hasProject && !history.some((run) => Date.parse(run.startedAt) >= started)) {
      const interrupted: FailedRun = {
        id: generateId(), startedAt: running.startedAt, completedAt: at, durationMs: Math.max(0, now - started),
        includeReasoning: running.includeReasoning, status: 'error', error: INTERRUPTED, findingCount: 0, opportunityCount: 0,
      };
      await store.set('analysis_history', running.analysedPath, keptRuns([...history, interrupted]));
      await failedOnProject(running.analysedPath, at);
      closed++;
    }
    await store.delete(RUNNING_ANALYSES, key);
  }
  return closed;
}

async function closeInterruptedScheduleRuns(at: string, runs: Running): Promise<number> {
  let closed = 0;
  for (const [id, run] of await store.entries<RunRecord>('schedule_runs')) {
    if (run.status !== 'generating' || runs(run.instance)) continue;
    await store.set('schedule_runs', id, { ...run, status: 'failed', completedAt: at, error: INTERRUPTED });
    closed++;
  }
  return closed;
}

/**
 * One copy of each analysis and each history: a project's are kept under its
 * analyzed path. Copies once kept under the project's ID go: nothing reads
 * them, and deleting the project left them behind.
 */
async function removeDuplicates(): Promise<number> {
  let removed = 0;
  for (const record of await store.all<{ id: string }>('projects')) {
    if (await store.delete('analysis_cache', record.id)) removed++;
  }
  for (const [key] of await store.entries('analysis_history')) {
    if (!path.isAbsolute(key) && await store.delete('analysis_history', key)) removed++;
  }
  return removed;
}

/** The ids of the projects analyzed at these paths. */
async function projectsAt(paths: ReadonlySet<string>): Promise<Set<string>> {
  return new Set((await store.all<ProjectRecord>('projects')).filter((p) => paths.has(analysedPathOfProject(p))).map((p) => p.id));
}

/** Clones older than STALE_CLONE_MS: what an analysis stopped mid-way left behind. */
async function removeStaleClones(now: number): Promise<number> {
  const root = cloneRoot();
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return 0; // no clone was ever made
  }
  let removed = 0;
  for (const name of entries) {
    const dir = path.join(root, name);
    try {
      const info = await stat(dir);
      if (now - info.mtimeMs < STALE_CLONE_MS) continue;
      await rm(dir, { recursive: true, force: true });
      removed++;
    } catch (err) {
      logger.warn(`Could not remove the stale clone ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return removed;
}

/**
 * Close what stopped processes left open: work recorded by a process whose
 * lease has lapsed (or by one from before leases), never what a process still
 * running owns, this one or another sharing the store as a rollout replaces
 * it. Then prune and remove what no process needs.
 */
export async function recoverAfterRestart(now = Date.now()): Promise<RecoveryReport> {
  const at = nowISO();
  const { live } = await liveInstances(now);
  const moved = await ledgerPerProject();
  if (moved > 0) logger.info(`${plural(moved, 'verified outcome')} moved to the ledger of the project each is of`);
  const runs: Running = (instance) => instance !== undefined && live.has(instance);
  await removeRetired();
  await webhooksAsKeptNow();
  const askedAgain = await projects.askAgain(runs);
  const report: RecoveryReport = {
    askedAgain: askedAgain.size,
    analyses: await closeInterruptedAnalyses(now, at, runs),
    scheduleRuns: await closeInterruptedScheduleRuns(at, runs),
    deliveries: await closeQueuedDeliveries(INTERRUPTED, (delivery) => runs(delivery.instance), await projectsAt(askedAgain)),
    fixes: await closeInterruptedFixes(runs, `${STOPPED} Ask for it again.`),
    sessions: await pruneEndedSessions(now),
    links: await pruneLinks(now),
    duplicateCaches: await removeDuplicates(),
    clones: await removeStaleClones(now),
  };
  if (Object.values(report).some((n) => n > 0)) {
    logger.info(
      `After the restart: ${plural(report.askedAgain, 'analysis that waited', 'analyses that waited')} asked for again; ${plural(report.analyses, 'analysis', 'analyses')}, ${plural(report.scheduleRuns, 'schedule run')}, `
      + `${plural(report.fixes, 'fix', 'fixes')} and ${plural(report.deliveries, 'push delivery', 'push deliveries')} closed as interrupted; ${plural(report.clones, 'stale clone')}, `
      + `${plural(report.duplicateCaches, 'duplicate analysis copy', 'duplicate analysis copies')}, ${plural(report.links, 'old link')} and ${plural(report.sessions, 'ended session')} removed`,
    );
  }
  return report;
}

/**
 * Recover now, and again each time the lease of another process sharing the
 * store lapses, until none is left: a rollout's new server boots while the
 * old one still runs, and what the old one leaves open when it stops is
 * closed once its lease says it has. Where each project stands is read again
 * with it: what the old one decided last was kept as its own version reads
 * it. Returns what stops the waiting (a closing server).
 */
export function recoverAsLeasesLapse(onError: (err: unknown) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const pass = async (): Promise<void> => {
    try {
      await recoverAfterRestart();
      await refreshStandings();
      const { nextLapse } = await liveInstances();
      if (nextLapse !== undefined && !stopped) {
        timer = setTimeout(() => void pass(), Math.max(1_000, nextLapse - Date.now() + 1_000));
        timer.unref();
      }
    } catch (err) {
      onError(err);
    }
  };
  void pass();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
