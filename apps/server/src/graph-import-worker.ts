/**
 * A snapshot import, on a worker thread: the snapshot is checked whole, then
 * written into the project's graph file in one transaction (better-sqlite3,
 * which runs on its caller's thread; up to 200,000 entities and 200,000
 * relationships held the server's thread while they were written). Its end
 * is the import's result or refusal (`graph-import.ts`).
 */

import { parentPort, workerData } from 'node:worker_threads';
import { createGraphClient, importGraphSnapshot } from '@recurrsive/graph';
import type { GraphImportRequest } from './graph-import.js';

const port = parentPort;
if (!port) throw new Error('graph-import-worker runs as a worker thread');
const request: GraphImportRequest = workerData;

try {
  const graph = await createGraphClient({ provider: 'sqlite', sqlitePath: request.graphFile, autoMigrate: true });
  try {
    port.postMessage({ type: 'done', result: await importGraphSnapshot(graph, request.snapshot) });
  } finally {
    await graph.dispose();
  }
} catch (err) {
  port.postMessage({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
}
port.close();
