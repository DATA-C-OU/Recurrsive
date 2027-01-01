/**
 * An analysis, in a process of its own. The pipeline is CPU work (parsing
 * every file, running the rules); on the server's thread it held every
 * request for as long as it took, the container's health check among them,
 * and a large repository got the server restarted mid-analysis. Here it
 * computes, and writes the run's knowledge graph into the project's graph
 * file (a write of the whole graph held the server's thread for 16 s on a
 * large repository). What it needs from outside the machine (the lookup of
 * known vulnerabilities) it asks the server for, which does all such I/O.
 */

import type { AdvisoryFact, LockedPackageFact, ProjectFacts } from '#core';
import { analyzeProject, productionEstimators, type AdvisorySource, type AnalysisRun } from '#engine';
import { createGraphClient } from '#graph';
import type { AnalysisRequest, AnalysisResult, RunGraph, ServedRun, ServerMessage, WorkerMessage } from './analysis-messages.js';
import { doJob, type JobPort } from './job.js';

/** The default database, asked through the server. */
function throughServer({ send, onAnswer }: JobPort<WorkerMessage, ServerMessage>): AdvisorySource {
  /** Lookups asked of the server, by id, until it answers. */
  const waiting = new Map<number, { resolve: (advisories: AdvisoryFact[]) => void; reject: (err: Error) => void }>();
  let next = 0;
  onAnswer((message) => {
    const pending = waiting.get(message.id);
    if (!pending) return;
    waiting.delete(message.id);
    if (message.type === 'advisories') pending.resolve(message.advisories);
    else pending.reject(new Error(message.message));
  });
  return {
    name: 'osv.dev',
    lookup: (packages: readonly LockedPackageFact[]) =>
      new Promise<AdvisoryFact[]>((resolve, reject) => {
        const id = next++;
        waiting.set(id, { resolve, reject });
        send({ type: 'lookup', id, packages: [...packages] });
      }),
  };
}

const analysisOf = (request: AnalysisRequest, port: JobPort<WorkerMessage, ServerMessage>): Promise<AnalysisRun> => analyzeProject(request.root, {
  ...(request.name ? { name: request.name } : {}),
  estimators: productionEstimators(request.signals),
  ...(request.analyzerIds && request.analyzerIds.length > 0 ? { analyzerIds: request.analyzerIds } : {}),
  disabledRules: request.disabledRules,
  ruleFeedback: request.ruleFeedback,
  // The most specific choice wins: the project's (an admin's), then the repository's own configuration, then the server's setting
  ...(request.lookup.chosen !== undefined ? { vulnerabilities: request.lookup.chosen } : {}),
  vulnerabilitiesByDefault: request.lookup.byDefault,
  advisorySource: throughServer(port),
  keepCode: request.keepCode,
  ...(request.factCacheFile ? { factCacheFile: request.factCacheFile } : {}),
  onStage: (stage, detail) => port.send({ type: 'stage', stage, detail }),
});

/** Of a run's facts, what the server reads. */
function factsServed(facts: ProjectFacts, isRead: boolean): ServedRun['facts'] {
  const { name, commit, stats, languages, frameworks, aiProviders, files, packages, symbols, imports } = facts;
  return { name, ...(commit === undefined ? {} : { commit }), stats, languages, frameworks, aiProviders, files, packages, symbols: isRead ? symbols : [], imports: isRead ? imports : [] };
}

/** Writes a run's graph into the project's graph file. */
async function written(file: string, project: string, { entities, relationships }: Pick<AnalysisRun, 'entities' | 'relationships'>): Promise<RunGraph> {
  const client = await createGraphClient({ provider: 'sqlite', sqlitePath: file, autoMigrate: true });
  try {
    await client.syncSnapshot(`engine:${project}`, entities, relationships);
  } finally {
    await client.dispose();
  }
  return { written: { entities: entities.length, relationships: relationships.length } };
}

/** What the server takes of a run, and the run's graph beside it: nothing else of the run is held from here on. */
function apart({ entities, relationships, facts, ...rest }: AnalysisRun, isRead: boolean): { run: ServedRun; contents: Pick<AnalysisRun, 'entities' | 'relationships'> } {
  return { run: { ...rest, facts: factsServed(facts, isRead) }, contents: { entities, relationships } };
}

doJob<AnalysisRequest, AnalysisResult, WorkerMessage, ServerMessage>(async (request, port) => {
  const { run, contents } = apart(await analysisOf(request, port), request.isRead);
  return { run, graph: request.graphFile ? await written(request.graphFile, run.facts.name, contents) : contents };
});
