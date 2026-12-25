/**
 * @module @recurrsive/server/boot-recovery
 *
 * What a restart interrupted, said as it is. Background work (an analysis, a
 * schedule's run, a batch, the analyses a push queued) lives in this
 * process: when the process stops mid-run, the stored record would otherwise
 * say "generating", "running" or "queued" for ever, and the analysis would
 * leave no trace in its project's history. A closing server records its own
 * (index.ts, preClose); what a process could not record (a crash, a kill, a
 * model call still waiting) is closed here: the analysis that was running
 * (recorded when it started, `RUNNING_ANALYSES`) in its project's history as
 * failed with the reason, the other records as failed with the reason. Each
 * record names the process that runs it, and is closed only once that
 * process's lease has lapsed (instance.ts): a rollout boots the new server
 * while the old one still runs. At boot, and again as the lease of another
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
import { RUNNING_ANALYSES, type RunningAnalysis } from './project-states.js';
import { keptRuns, ledgerPerProject } from './run-history.js';
import type { AnalysisHistoryEntry, FailedRun } from './state.js';
import { closeQueuedDeliveries } from './push-hook.js';
import { analysedPathOfProject, type ProjectRecord } from './project-records.js';
import { pruneEndedSessions } from './middleware/sessions.js';
import { liveInstances } from './instance.js';
import { refreshStandings } from './standings.js';

const logger = createLogger({ context: { component: 'server:boot-recovery' } });

/** Why work ended that the server's stopping cut short: said when it closes, or at the next boot for what it could not close. */
export const INTERRUPTED = 'Interrupted: the server stopped while this was running. Run it again.';

/** A clone younger than this may belong to another server process sharing the directory: left alone. */
const STALE_CLONE_MS = 60 * 60_000;

/** Whether a server process that is still running (its lease held) owns the work: then it is not closed. */
type Running = (instance: string | undefined) => boolean;

interface RunRecord { id: string; status: string; completedAt: string | null; error: string | null; instance?: string }
interface BatchRecord {
  batch_id: string;
  status: string;
  completed_at: string | null;
  instance?: string;
  projects: Array<{ status: string; completed_at: string | null; error?: string }>;
}

export interface RecoveryReport {
  /** Analyses closed in their project's history as interrupted. */
  analyses: number;
  scheduleRuns: number;
  batches: number;
  /** Push deliveries whose analyses were queued or running. */
  deliveries: number;
  clones: number;
  duplicateCaches: number;
  /** Sessions that ended more than a day ago, pruned. */
  sessions: number;
}

/** Whether a project is recorded for the analyzed path (an analysis records it once its clone is done). */
async function projectExists(analysedPath: string): Promise<boolean> {
  return (await store.all<ProjectRecord>('projects')).some((p) => analysedPathOfProject(p) === analysedPath);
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

/** A batch's unfinished projects fail; the batch is failed if none finished, partial otherwise. */
async function closeInterruptedBatches(at: string, runs: Running): Promise<number> {
  let closed = 0;
  for (const [id, batch] of await store.entries<BatchRecord>('batches')) {
    if ((batch.status !== 'pending' && batch.status !== 'running') || runs(batch.instance)) continue;
    const projects = batch.projects.map((p) =>
      p.status === 'pending' || p.status === 'running' ? { ...p, status: 'failed', completed_at: at, error: INTERRUPTED } : p,
    );
    const status = projects.every((p) => p.status === 'failed') ? 'failed' : 'partial';
    await store.set('batches', id, { ...batch, status, completed_at: at, projects });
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
  const report: RecoveryReport = {
    analyses: await closeInterruptedAnalyses(now, at, runs),
    scheduleRuns: await closeInterruptedScheduleRuns(at, runs),
    batches: await closeInterruptedBatches(at, runs),
    deliveries: await closeQueuedDeliveries(INTERRUPTED, (delivery) => runs(delivery.instance)),
    sessions: await pruneEndedSessions(now),
    duplicateCaches: await removeDuplicates(),
    clones: await removeStaleClones(now),
  };
  if (Object.values(report).some((n) => n > 0)) {
    logger.info(
      `After the restart: ${plural(report.analyses, 'analysis', 'analyses')}, ${plural(report.scheduleRuns, 'schedule run')}, ${plural(report.batches, 'batch', 'batches')} `
      + `and ${plural(report.deliveries, 'push delivery', 'push deliveries')} closed as interrupted; ${plural(report.clones, 'stale clone')}, `
      + `${plural(report.duplicateCaches, 'duplicate analysis copy', 'duplicate analysis copies')} and ${plural(report.sessions, 'ended session')} removed`,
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
