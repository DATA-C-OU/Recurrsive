/**
 * Runs an analysis on its own worker thread (`analysis-worker.ts`), so the
 * server keeps answering while it runs, and its memory is the worker's,
 * given back when it ends. This thread does the analysis's I/O outside the
 * process: the worker's lookups of known vulnerabilities are asked here,
 * through the same network path every other outbound request takes.
 */

import { Worker } from 'node:worker_threads';
import { osvSource, type PipelineStage } from '@recurrsive/engine';
import type { AnalysisRequest, AnalysisResult, ServerMessage, WorkerMessage } from './analysis-messages.js';

/** The worker's entry: built next to this module; run from the sources (the server's own tests), the build's. */
const WORKER_ENTRY = new URL(import.meta.url.endsWith('.ts') ? '../dist/analysis-worker.js' : './analysis-worker.js', import.meta.url);

/** The analysis `request` describes, on a worker; `onStage` hears its progress. */
export function analyzeInWorker(request: AnalysisRequest, onStage: (stage: PipelineStage, detail: string) => void): Promise<AnalysisResult> {
  return new Promise<AnalysisResult>((resolve, reject) => {
    const worker = new Worker(WORKER_ENTRY, { workerData: request });
    let settled = false;
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      finish();
    };
    const answer = (message: ServerMessage): void => worker.postMessage(message);
    worker.on('message', (message: WorkerMessage) => {
      switch (message.type) {
        case 'stage':
          onStage(message.stage, message.detail);
          return;
        case 'lookup':
          osvSource().lookup(message.packages).then(
            (advisories) => answer({ type: 'advisories', id: message.id, advisories }),
            (err: unknown) => answer({ type: 'lookup-failed', id: message.id, message: err instanceof Error ? err.message : String(err) }),
          );
          return;
        case 'done':
          settle(() => resolve(message.result));
          return;
        case 'failed':
          settle(() => reject(new Error(message.message)));
      }
    });
    worker.on('error', (err) => settle(() => reject(err)));
    worker.on('exit', (code) => settle(() => reject(new Error(`The analysis stopped before it finished (its thread exited with code ${code}).`))));
  });
}
