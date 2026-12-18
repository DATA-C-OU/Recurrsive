/**
 * Where a snapshot import is written: a project's knowledge graph kept in a
 * file is written by a worker thread (`graph-import-worker.ts`), so the
 * server keeps answering while it writes; one kept in memory lives on this
 * thread and is written here.
 */

import { importGraphSnapshot, type ExtendedGraphClient, type SnapshotImport, type SnapshotRefusal } from '@recurrsive/graph';
import { runOnWorker, workerEntry } from './worker-job.js';

/** What the worker is given: the graph file, and the snapshot as the request sent it. */
export interface GraphImportRequest {
  graphFile: string;
  snapshot: unknown;
}

const WORKER_ENTRY = workerEntry('graph-import-worker');

/** Import a snapshot into a project's graph: in its file, from a worker; else into the graph this thread holds. */
export function importSnapshot(graph: { file: string } | { client: ExtendedGraphClient }, snapshot: unknown): Promise<SnapshotImport | SnapshotRefusal> {
  if ('client' in graph) return importGraphSnapshot(graph.client, snapshot);
  const request: GraphImportRequest = { graphFile: graph.file, snapshot };
  return runOnWorker<SnapshotImport | SnapshotRefusal>(WORKER_ENTRY, request, 'The snapshot import');
}
