/**
 * Where each project stands, kept beside its results: whether it passes its
 * gate and what its inbox asks, counted; what each rule found in it; and what
 * was decided of it. It is
 * written each time its results are (an analysis, a decision, one undone), so
 * a list of projects, the list of rules and that of connections say it without
 * opening any of them, and say what each one's own pages say.
 *
 * It is what this version of the inbox and the gate makes of the results.
 * After an upgrade, those another version made are made again when the server
 * starts.
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { addUnder, createLogger, inTextOrder, plural, type Opportunity } from '#core';
import { foundByRule, projectInbox, standingOf, standingVersion, storedCoverage, type ProjectStanding, type FoundByRule } from '#engine';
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
  /** What each rule found in it, and what became of that. */
  found: FoundByRule[];
  /** Every opportunity somebody decided on, or an analysis verified. */
  decided: Decided[];
}

/** What was decided of an opportunity. */
export type Decided = Pick<Opportunity, 'id' | 'status' | 'category'>;

/** What this version made, whole: one kept before something was added to it is made again. */
const current = (kept: Partial<KeptStanding> | null | undefined): KeptStanding | null =>
  (kept?.madeBy === standingVersion() && kept.decided ? (kept as KeptStanding) : null);

/** Keep where a project stands with these results. */
export async function keepStanding(analysedPath: string, results: Pick<AnalysisCache, 'opportunities' | 'coverage' | 'gate' | 'analyzedAt'>): Promise<void> {
  const inbox = projectInbox({
    opportunities: results.opportunities,
    coverage: storedCoverage(results.coverage),
    ...(results.gate ? { inForce: results.gate } : {}),
    since: results.analyzedAt,
  });
  const decided = results.opportunities.flatMap(({ id, status, category }): Decided[] => (status === 'proposed' ? [] : [{ id, status, category }]));
  await store.set(STANDINGS, analysedPath, { madeBy: standingVersion(), standing: standingOf(inbox), found: foundByRule(results.opportunities), decided } satisfies KeptStanding);
}

/** Where a project stands; null before its first analysis (and, just after an upgrade, until it is read again). */
export async function standingOfProject(project: ProjectRecord): Promise<ProjectStanding | null> {
  return current(await store.get<KeptStanding>(STANDINGS, analysedPathOfProject(project)))?.standing ?? null;
}

/** Where every project stands, by the path it is analyzed at, in one read. */
export async function allStandings(): Promise<(project: ProjectRecord) => ProjectStanding | null> {
  const kept = new Map(await store.entries<KeptStanding>(STANDINGS));
  return (project) => current(kept.get(analysedPathOfProject(project)))?.standing ?? null;
}

/** What was decided in every project, by the path it is analyzed at, in one read. */
export async function allDecided(): Promise<(project: ProjectRecord) => readonly Decided[]> {
  const kept = new Map(await store.entries<KeptStanding>(STANDINGS));
  return (project) => current(kept.get(analysedPathOfProject(project)))?.decided ?? [];
}

/** What a rule found in one of the projects. */
export interface FoundInProject extends Omit<FoundByRule, 'rule'> {
  project: { id: string; slug: string; name: string };
}

/** What each rule found in the projects analyzed here, by the rule's id, in one read; the projects by name. */
export async function foundHere(): Promise<ReadonlyMap<string, readonly FoundInProject[]>> {
  const kept = new Map(await store.entries<KeptStanding>(STANDINGS));
  const here = new Map<string, FoundInProject[]>();
  const projects = (await store.all<ProjectRecord>('projects')).sort((a, b) => inTextOrder(a.name, b.name));
  for (const project of projects) {
    for (const { rule, ...found } of current(kept.get(analysedPathOfProject(project)))?.found ?? []) {
      addUnder(here, rule, { project: { id: project.id, slug: project.slug, name: project.name }, ...found });
    }
  }
  return here;
}

/**
 * After an upgrade, what the analyses already made say that a version before
 * did not keep of them: where a project stands, when its standing is not this
 * version's, and the commit it was analyzed at. One project at a time, the
 * server answering between two.
 */
export async function refreshStandings(): Promise<void> {
  const standing = await allStandings();
  let read = 0;
  for (const project of await store.all<ProjectRecord>('projects')) {
    if (project.lastAnalysis === null || (standing(project) && project.commit !== undefined)) continue;
    const analysedPath = analysedPathOfProject(project);
    const results = await store.get<AnalysisCache>('analysis_cache', analysedPath);
    // An analysis that ended meanwhile has kept a newer one
    if (results && !(await standingOfProject(project))) {
      await keepStanding(analysedPath, results);
      read++;
    }
    const now = results && await store.get<ProjectRecord>('projects', project.id);
    if (now && now.commit === undefined) await store.set('projects', project.id, { ...now, commit: results.commit ?? null });
    await nextTurn();
  }
  if (read > 0) logger.info(`Read again where ${plural(read, 'project stands', 'projects stand')}, after an upgrade`);
}
