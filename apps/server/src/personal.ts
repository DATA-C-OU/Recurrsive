/**
 * A server that is one person's, on the computer their code is on: what
 * `open` starts. It may analyze any folder its person can read, and the
 * results of each are kept where a terminal and an agent keep them, in the
 * folder itself (`engine`'s project-folder): whoever analyzes the project or
 * decides something next, all of them show it. What the server keeps of such
 * a project in its store is a working copy, taken again when the folder holds
 * something else.
 *
 * A repository given by its address is cloned, analyzed and kept as on any
 * other server.
 */

import type { KeptCode, ReasoningRecord } from '#core';
import {
  graphFileIn, loadOpportunityManager, outputDirectoryOf, projectConfigOf, readAnalysisSummary, readFindings, readRunHistory, readStoredCode, selectAnalyzers, stampOf, suppressedCounts,
  type AnalysisSummaryFile, type RunRecord,
} from '#engine';
import { isPersonal } from './config/personal.js';
import { addToLedger } from './run-history.js';
import { isGitUrl } from './project-records.js';
import type { AnalysisCache, AnalysisHistoryEntry, SuccessfulRun } from './state.js';

/** Where the results of the folders analyzed here are, by the folder: asked for often, and by what cannot wait for a file to be read. */
const folders = new Map<string, string>();

/** The directory a folder's results are in; undefined for a clone, and on a server that is not one person's. */
export const folderOf = (analysedPath: string): string | undefined => folders.get(analysedPath);

/** Find where a project's results are, as its configuration says now: before anything of it is read. */
export async function settleFolder(analysedPath: string, repository: string): Promise<void> {
  if (isPersonal() && !isGitUrl(repository)) folders.set(analysedPath, await outputDirectoryOf(analysedPath));
}

/** What each folder held when it was last read or written here, by its stamp: the working copy in the store is of that. */
const held = new Map<string, string>();

/** The folder of a project when it holds something else than it did, and the stamp of what it holds; null when it does not. */
export async function changedSince(analysedPath: string): Promise<{ folder: string; stamp: string } | null> {
  const folder = folderOf(analysedPath);
  const stamp = folder ? await stampOf(folder) : null;
  return folder && stamp !== null && stamp !== held.get(analysedPath) ? { folder, stamp } : null;
}

/** What a folder holds is what the store has: as it was when it was read, or as it was just written. */
export async function keepHeld(analysedPath: string, stamp?: string): Promise<void> {
  const now = stamp ?? (await stampOf(folderOf(analysedPath) ?? ''));
  if (now !== null) held.set(analysedPath, now);
}

/** The store has nothing of it any more: what the folder holds is read again if its project comes back. */
export const letGo = (analysedPath: string): void => { held.delete(analysedPath); };

/** The graph of a folder's project; undefined where the server keeps its own. */
export const graphInFolder = (analysedPath: string): string | undefined => {
  const folder = folderOf(analysedPath);
  return folder && graphFileIn(folder);
};

/** What a folder's own configuration asks of an analysis of it, as the command line does: its name, and which analyzers run. */
export async function askedByFolder(analysedPath: string): Promise<{ name?: string; analyzerIds?: string[] }> {
  const config = folderOf(analysedPath) ? await projectConfigOf(analysedPath) : null;
  if (!config) return {};
  const { ids } = selectAnalyzers(undefined, config.analyzers.enabled, config.analyzers.disabled);
  return { ...(config.project ? { name: config.project.name } : {}), ...(ids ? { analyzerIds: ids } : {}) };
}

const NOT_READ: ReasoningRecord = { requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 };

/** When a run that began then and took this long was over. */
const endOf = (startedAt: string, durationMs: number): string => new Date(Date.parse(startedAt) + durationMs).toISOString();

/** A run's id: one written before a run had any is known by when it began. */
const idOf = ({ run_id, analyzed_at }: Pick<RunRecord, 'run_id' | 'analyzed_at'>): string => run_id ?? analyzed_at;

/** What a folder keeps, as the server serves it. */
export interface Kept {
  results: AnalysisCache & { runId: string };
  code: KeptCode | null;
  summary: AnalysisSummaryFile;
}

/** The latest analysis in a folder; null when it keeps none, or none this version reads. */
export async function keptIn(folder: string): Promise<Kept | null> {
  const [summary, findings, manager, code] = await Promise.all([readAnalysisSummary(folder), readFindings(folder), loadOpportunityManager(folder), readStoredCode(folder)]);
  if (!summary || !findings || !manager) return null;
  const { applied = [], unused = [], invalid = [] } = summary.suppressions ?? {};
  return {
    summary, code,
    results: {
      runId: idOf(summary),
      findings,
      opportunities: manager.list(),
      explanations: summary.explanations ?? NOT_READ,
      ...(summary.brief ? { brief: summary.brief } : {}),
      ...(summary.engine_version ? { engineVersion: summary.engine_version } : {}),
      ...(summary.ran_in_full ? { ranInFull: summary.ran_in_full } : {}),
      ...(summary.commit ? { commit: summary.commit } : {}),
      ...(summary.production ? { production: summary.production } : {}),
      ...(summary.coverage ? { coverage: summary.coverage } : {}),
      ...(summary.gate ? { gate: summary.gate } : {}),
      analyzedAt: endOf(summary.analyzed_at, summary.duration_ms),
      durationMs: summary.duration_ms,
      stats: summary.stats,
      suppressions: { applied, unused, invalid, byRule: suppressedCounts(applied) },
    },
  };
}

/** A line of a folder's history, as the server's pages read a run; none for one that did not record its health. */
function runOf(run: RunRecord, analysedPath: string): SuccessfulRun[] {
  if (run.health === undefined || !run.by_dimension) return [];
  return [{
    id: idOf(run), status: 'success', error: null,
    startedAt: run.analyzed_at, completedAt: endOf(run.analyzed_at, run.duration_ms), durationMs: run.duration_ms,
    includeReasoning: run.explanations?.requested ?? false, explanations: run.explanations ?? NOT_READ,
    findingCount: run.findings, opportunityCount: run.opportunities, healthScore: run.health, dimensionCounts: run.by_dimension,
    project: analysedPath, suppressed: run.suppressed ?? 0,
    ...(run.commit ? { commit: run.commit } : {}),
    ...(run.production ? { production: run.production } : {}),
    ...(run.coverage ? { coverage: run.coverage } : {}),
    ...(run.engine_version ? { engineVersion: run.engine_version } : {}),
  }];
}

/** The runs made in a folder that a history does not have yet, oldest first, what they verified added to the project's ledger. */
export async function runsSince(folder: string, analysedPath: string, history: readonly AnalysisHistoryEntry[]): Promise<SuccessfulRun[]> {
  const known = new Set(history.map((run) => run.id));
  const all = await readRunHistory(folder);
  // After the newest both have: an older one the history has no more was let go of, not missed
  const newest = all.map((run) => known.has(idOf(run))).lastIndexOf(true);
  const since = all.slice(newest + 1);
  await addToLedger(analysedPath, since.flatMap((run) => run.outcomes ?? []));
  return since.flatMap((run) => runOf(run, analysedPath));
}
