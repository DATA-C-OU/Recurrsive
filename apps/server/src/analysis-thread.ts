/**
 * Runs an analysis on its own worker thread (`analysis-worker.ts`), so the
 * server keeps answering while it runs, and its memory is the worker's,
 * given back when it ends. This thread does the analysis's I/O outside the
 * process: the worker's lookups of known vulnerabilities are asked here,
 * through the same network path every other outbound request takes.
 */

import { osvSource, type PipelineStage } from '@recurrsive/engine';
import type { AnalysisRequest, AnalysisResult, ServerMessage, WorkerMessage } from './analysis-messages.js';
import { runOnWorker, workerEntry } from './worker-job.js';

const WORKER_ENTRY = workerEntry('analysis-worker');

/** The analysis `request` describes, on a worker; `onStage` hears its progress. */
export function analyzeInWorker(request: AnalysisRequest, onStage: (stage: PipelineStage, detail: string) => void): Promise<AnalysisResult> {
  return runOnWorker<AnalysisResult, Exclude<WorkerMessage, { type: 'done' } | { type: 'failed' }>>(WORKER_ENTRY, request, 'The analysis', (message, worker) => {
    const answer = (reply: ServerMessage): void => worker.postMessage(reply);
    if (message.type === 'stage') {
      onStage(message.stage, message.detail);
      return;
    }
    osvSource().lookup(message.packages).then(
      (advisories) => answer({ type: 'advisories', id: message.id, advisories }),
      (err: unknown) => answer({ type: 'lookup-failed', id: message.id, message: err instanceof Error ? err.message : String(err) }),
    );
  });
}
