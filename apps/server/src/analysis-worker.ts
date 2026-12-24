/**
 * An analysis, on a worker thread. The pipeline is CPU work (parsing every
 * file, running the rules); on the server's thread it held every request for
 * as long as it took, the container's health check among them, and a large
 * repository got the server restarted mid-analysis. Here it computes, and
 * writes the run's knowledge graph into the project's graph file (a write of
 * the whole graph held the server's thread for 16 s on a large repository).
 * What it needs from outside the process (the lookup of known
 * vulnerabilities) it asks the server thread for, which does all such I/O.
 */

import { parentPort, workerData } from 'node:worker_threads';
import type { AdvisoryFact, LockedPackageFact } from '@recurrsive/core';
import { analyzeProject, productionEstimators, type AdvisorySource, type AnalysisRun } from '@recurrsive/engine';
import { createGraphClient } from '@recurrsive/graph';
import type { AnalysisRequest, AnalysisResult, RunGraph, ServerMessage, WorkerMessage } from './analysis-messages.js';

const port = parentPort;
if (!port) throw new Error('analysis-worker runs as a worker thread');
const request: AnalysisRequest = workerData;
const send = (message: WorkerMessage): void => port.postMessage(message);

/** Lookups asked of the server thread, by id, until it answers. */
const waiting = new Map<number, { resolve: (advisories: AdvisoryFact[]) => void; reject: (err: Error) => void }>();
let next = 0;
port.on('message', (message: ServerMessage) => {
  const pending = waiting.get(message.id);
  if (!pending) return;
  waiting.delete(message.id);
  if (message.type === 'advisories') pending.resolve(message.advisories);
  else pending.reject(new Error(message.message));
});

/** The default database, asked through the server thread. */
const throughServer: AdvisorySource = {
  name: 'osv.dev',
  lookup: (packages: readonly LockedPackageFact[]) =>
    new Promise<AdvisoryFact[]>((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject });
      send({ type: 'lookup', id, packages: [...packages] });
    }),
};

try {
  const run = await analyzeProject(request.root, {
    estimators: productionEstimators(request.signals),
    ...(request.analyzerIds && request.analyzerIds.length > 0 ? { analyzerIds: request.analyzerIds } : {}),
    disabledRules: request.disabledRules,
    ruleFeedback: request.ruleFeedback,
    // The most specific choice wins: the project's (an admin's), then the repository's own configuration, then the server's setting
    ...(request.lookup.chosen !== undefined ? { vulnerabilities: request.lookup.chosen } : {}),
    vulnerabilitiesByDefault: request.lookup.byDefault,
    advisorySource: throughServer,
    keepCode: request.keepCode,
    ...(request.factCacheFile ? { factCacheFile: request.factCacheFile } : {}),
    onStage: (stage, detail) => send({ type: 'stage', stage, detail }),
  });
  send({ type: 'done', result: await kept(run) });
} catch (err) {
  send({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
}
port.close();

/** What the server thread keeps of a run: its graph written here when the project has a graph file, and none of what the server never reads. */
async function kept(run: AnalysisRun): Promise<AnalysisResult> {
  const { entities, relationships, facts, ...rest } = run;
  const { calls: _calls, ...served } = facts;
  let graph: RunGraph = { entities, relationships };
  if (request.graphFile) {
    const client = await createGraphClient({ provider: 'sqlite', sqlitePath: request.graphFile, autoMigrate: true });
    try {
      await client.syncSnapshot(`engine:${facts.name}`, entities, relationships);
    } finally {
      await client.dispose();
    }
    graph = { written: { entities: entities.length, relationships: relationships.length } };
  }
  return { run: { ...rest, facts: served }, graph };
}
