/**
 * @module @recurrsive/server/boot-recovery
 *
 * What a restart interrupted, said as it is. Background work (a schedule's
 * run, a batch) lives in this process: when the process stops mid-run, the
 * stored record would otherwise say "generating" or "running" for ever. At
 * boot, before anything new starts, such records are closed as failed with
 * the reason, and clones left behind by an analysis that never finished are
 * removed (an analysis removes its clone when it ends).
 */

import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { createLogger, nowISO, plural } from '@recurrsive/core';
import { store } from './store.js';
import { cloneRoot } from './security/paths.js';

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

export interface RecoveryReport { scheduleRuns: number; batches: number; clones: number; duplicateCaches: number }

export async function recoverAfterRestart(now = Date.now()): Promise<RecoveryReport> {
  const report: RecoveryReport = { scheduleRuns: 0, batches: 0, clones: 0, duplicateCaches: 0 };
  const at = nowISO();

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

  if (report.scheduleRuns + report.batches + report.clones + report.duplicateCaches > 0) {
    logger.info(`After the restart: ${plural(report.scheduleRuns, 'schedule run')} and ${plural(report.batches, 'batch', 'batches')} closed as interrupted, ${plural(report.clones, 'stale clone')} and ${plural(report.duplicateCaches, 'duplicate analysis copy', 'duplicate analysis copies')} removed`);
  }
  return report;
}
