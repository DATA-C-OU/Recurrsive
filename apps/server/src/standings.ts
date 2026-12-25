/**
 * Where each project stands, kept beside its results: whether it passes its
 * gate and what its inbox asks, counted. It is written each time its results
 * are (an analysis, a decision, one undone), so a list of projects says it
 * without opening any of them, and says what each one's own pages say.
 *
 * It is what this version of the inbox and the gate makes of the results.
 * After an upgrade, those another version made are made again when the server
 * starts.
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { createLogger, plural } from '@recurrsive/core';
import { projectInbox, standingOf, standingVersion, storedCoverage, type ProjectStanding } from '@recurrsive/engine';
import { analysedPathOfProject, type ProjectRecord } from './project-records.js';
import type { AnalysisCache } from './state.js';
import { store } from './store.js';

const logger = createLogger({ context: { component: 'server:standings' } });

/** The table, by the path each project is analyzed at. */
export const STANDINGS = 'standings';

interface KeptStanding {
  /** The code that made it (the engine's `standingVersion`). */
  madeBy: string;
  standing: ProjectStanding;
}

const current = (kept: KeptStanding | null | undefined): ProjectStanding | null => (kept?.madeBy === standingVersion() ? kept.standing : null);

/** Keep where a project stands with these results. */
export async function keepStanding(analysedPath: string, results: Pick<AnalysisCache, 'opportunities' | 'coverage' | 'gate' | 'analyzedAt'>): Promise<void> {
  const inbox = projectInbox({
    opportunities: results.opportunities,
    coverage: storedCoverage(results.coverage),
    ...(results.gate ? { inForce: results.gate } : {}),
    since: results.analyzedAt,
  });
  await store.set(STANDINGS, analysedPath, { madeBy: standingVersion(), standing: standingOf(inbox) } satisfies KeptStanding);
}

/** Where a project stands; null before its first analysis (and, just after an upgrade, until it is read again). */
export async function standingOfProject(project: ProjectRecord): Promise<ProjectStanding | null> {
  return current(await store.get<KeptStanding>(STANDINGS, analysedPathOfProject(project)));
}

/** Where every project stands, by the path it is analyzed at, in one read. */
export async function allStandings(): Promise<(project: ProjectRecord) => ProjectStanding | null> {
  const kept = new Map(await store.entries<KeptStanding>(STANDINGS));
  return (project) => current(kept.get(analysedPathOfProject(project)));
}

/** Read again where the analyzed projects stand whose standing is not this version's: one at a time, the server answering between two. */
export async function refreshStandings(): Promise<void> {
  const standing = await allStandings();
  let read = 0;
  for (const project of await store.all<ProjectRecord>('projects')) {
    if (project.lastAnalysis === null || standing(project)) continue;
    const analysedPath = analysedPathOfProject(project);
    const results = await store.get<AnalysisCache>('analysis_cache', analysedPath);
    // An analysis that ended meanwhile has kept a newer one
    if (results && !(await standingOfProject(project))) {
      await keepStanding(analysedPath, results);
      read++;
    }
    await nextTurn();
  }
  if (read > 0) logger.info(`Read again where ${plural(read, 'project stands', 'projects stand')}, after an upgrade`);
}
