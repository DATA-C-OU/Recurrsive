/**
 * What is kept of a project's past, and for how long: its runs, and what they
 * verified. A project analyzed on every push makes a hundred runs in days, so
 * keeping the newest hundred kept no month to compare with. The recent runs
 * are kept as they are; of those before, one a week, the last that completed,
 * for years. What was verified (fixes, regressions) is a ledger of its own,
 * kept per project: a run that is dropped takes none of it along, and one
 * project's never pushes out another's.
 */

import type { Outcome } from '@recurrsive/opportunities';
import { addUnder, inTextOrder } from '@recurrsive/core';
import type { AnalysisHistoryEntry, SuccessfulRun } from './state.js';
import { store } from './store.js';

/** Runs kept as they are, the newest. */
export const RECENT_RUNS = 100;
/** Weeks before those of which the last completed run is kept: ten years. */
export const WEEKS_KEPT = 520;
/** Outcomes kept per project, the newest. */
export const MAX_OUTCOMES = 5_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The week a moment is in, Monday to Sunday (UTC), as a number (day 0 of the epoch was a Thursday). */
const weekOf = (at: string): number => Math.floor((Date.parse(at) / DAY_MS + 3) / 7);

/** The runs of a history that are kept, oldest first: applied again after each run, it gives the same as applied once at the end. */
export function keptRuns(history: readonly AnalysisHistoryEntry[]): AnalysisHistoryEntry[] {
  if (history.length <= RECENT_RUNS) return [...history];
  const older = history.slice(0, -RECENT_RUNS);
  const lastOfWeek = new Map<number, SuccessfulRun>();
  for (const run of older) if (run.status === 'success') lastOfWeek.set(weekOf(run.completedAt), run);
  return [...[...lastOfWeek.values()].slice(-WEEKS_KEPT), ...history.slice(-RECENT_RUNS)];
}

// ── The ledger ───────────────────────────────────────────────────────────────

const LEDGER = 'outcomes';

/** What was verified of a project's opportunities, oldest first. */
export async function outcomesOf(project: string): Promise<Outcome[]> {
  return (await store.get<Outcome[]>(LEDGER, project)) ?? [];
}

/** More of it, as a run observed it. */
export async function addToLedger(project: string, observed: readonly Outcome[]): Promise<void> {
  if (observed.length === 0) return;
  await store.set(LEDGER, project, [...(await outcomesOf(project)), ...observed].slice(-MAX_OUTCOMES));
}

/** An outcome as it was kept before the ledger was each project's: a row of its own, with the project in it. */
type SharedRow = Outcome & { project?: string };

/**
 * Moves the rows of the ledger all projects shared into each project's own.
 * Stopped anywhere, it starts over with nothing lost or written twice: a
 * project's ledger is written before its rows are removed, and an outcome it
 * has already is not added again. Returns the rows moved.
 */
export async function ledgerPerProject(): Promise<number> {
  const rows = (await store.entries<SharedRow | Outcome[]>(LEDGER)).filter((entry): entry is [string, SharedRow] => !Array.isArray(entry[1]));
  const byProject = new Map<string, Outcome[]>();
  for (const [, { project, ...outcome }] of rows) if (project !== undefined) addUnder(byProject, project, outcome);
  const idOf = (o: Outcome): string => `${o.at} ${o.opportunityId} ${o.kind}`;
  for (const [project, moved] of byProject) {
    const own = await outcomesOf(project);
    const has = new Set(own.map(idOf));
    await store.set(LEDGER, project, [...own, ...moved.filter((o) => !has.has(idOf(o)))].sort((a, b) => inTextOrder(a.at, b.at)).slice(-MAX_OUTCOMES));
  }
  for (const [id] of rows) await store.delete(LEDGER, id);
  return rows.length;
}
