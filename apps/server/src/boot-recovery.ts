/**
 * @module @recurrsive/server/boot-recovery
 *
 * What a restart interrupted, said as it is. Background work (an analysis, a
 * schedule's run, a batch, the analyses a push queued) lives in this
 * process: when the process stops mid-run, the stored record would otherwise
 * say "generating", "running" or "queued" for ever, and the analysis would
 * leave no trace in its project's history. At boot, before anything new
 * starts, the analysis that was running (recorded when it started,
 * `RUNNING_ANALYSES`) is closed in its project's history as failed with the
 * reason, such records are closed as failed with the reason, clones left
 * behind by an analysis that never finished are removed (an analysis removes
 * its clone when it ends), and sessions that ended more than a day ago are
 * pruned (as every hour while the server runs).
 */

import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createLogger, generateId, nowISO, plural } from '@recurrsive/core';
import { store } from './store.js';
import { cloneRoot } from './security/paths.js';
import { RUNNING_ANALYSES, type RunningAnalysis } from './project-states.js';
import { MAX_HISTORY_ENTRIES, type AnalysisHistoryEntry, type FailedRun } from './state.js';
import { closeQueuedDeliveries } from './push-hook.js';
import { analysedPathOfProject, type ProjectRecord } from './project-records.js';
import { pruneEndedSessions } from './middleware/sessions.js';

const logger = createLogger({ context: { component: 'server:boot-recovery' } });

export const INTERRUPTED = 'Interrupted: the server restarted while this was running. Run it again.';

/** A clone younger than this may belong to another server process sharing the directory: left alone. */
const STALE_CLONE_MS = 60 * 60_000;

interface RunRecord { id: string; status: string; completedAt: string | null; error: string | null }
interface BatchRecord {
  batch_id: string;
  status: string;
  completed_at: string | null;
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

/** Whether a project is recorded for the analysed path (an analysis records it once its clone is done). */
async function projectExists(analysedPath: string): Promise<boolean> {
  return (await store.all<ProjectRecord>('projects')).some((p) => analysedPathOfProject(p) === analysedPath);
}

export async function recoverAfterRestart(now = Date.now()): Promise<RecoveryReport> {
  const report: RecoveryReport = { analyses: 0, scheduleRuns: 0, batches: 0, deliveries: 0, clones: 0, duplicateCaches: 0, sessions: 0 };
  const at = nowISO();

  // The analysis that was running: a failed run in its project's history, unless the run was recorded
  // before the process stopped (it stopped between recording the run and clearing this)
  for (const [key, running] of await store.entries<RunningAnalysis>(RUNNING_ANALYSES)) {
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
      await store.set('analysis_history', running.analysedPath, [...history, interrupted].slice(-MAX_HISTORY_ENTRIES));
      report.analyses++;
    }
    await store.delete(RUNNING_ANALYSES, key);
  }

  for (const [id, run] of await store.entries<RunRecord>('schedule_runs')) {
    if (run.status !== 'generating') continue;
    await store.set('schedule_runs', id, { ...run, status: 'failed', completedAt: at, error: INTERRUPTED });
    report.scheduleRuns++;
  }

  for (const [id, batch] of await store.entries<BatchRecord>('batches')) {
    if (batch.status !== 'pending' && batch.status !== 'running') continue;
    const projects = batch.projects.map((p) =>
      p.status === 'pending' || p.status === 'running' ? { ...p, status: 'failed', completed_at: at, error: INTERRUPTED } : p,
    );
    const status = projects.every((p) => p.status === 'failed') ? 'failed' : 'partial';
    await store.set('batches', id, { ...batch, status, completed_at: at, projects });
    report.batches++;
  }

  report.deliveries = await closeQueuedDeliveries(INTERRUPTED);
  report.sessions = await pruneEndedSessions(now);

  // One copy of each analysis: its project's state keeps it under the analysed path. Copies once kept
  // under the project's ID as well go (nothing reads them any more).
  for (const record of await store.all<{ id: string }>('projects')) {
    if (await store.delete('analysis_cache', record.id)) report.duplicateCaches++;
  }

  const root = cloneRoot();
  let entries: string[] = [];
  try {
    entries = await readdir(root);
  } catch {
    entries = []; // no clone was ever made
  }
  for (const name of entries) {
    const dir = path.join(root, name);
    try {
      const info = await stat(dir);
      if (now - info.mtimeMs < STALE_CLONE_MS) continue;
      await rm(dir, { recursive: true, force: true });
      report.clones++;
    } catch (err) {
      logger.warn(`Could not remove the stale clone ${dir}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (Object.values(report).some((n) => n > 0)) {
    logger.info(
      `After the restart: ${plural(report.analyses, 'analysis', 'analyses')}, ${plural(report.scheduleRuns, 'schedule run')}, ${plural(report.batches, 'batch', 'batches')} `
      + `and ${plural(report.deliveries, 'push delivery', 'push deliveries')} closed as interrupted; ${plural(report.clones, 'stale clone')}, `
      + `${plural(report.duplicateCaches, 'duplicate analysis copy', 'duplicate analysis copies')} and ${plural(report.sessions, 'ended session')} removed`,
    );
  }
  return report;
}
