/**
 * Runs an analysis in a process of its own (`analysis-worker.ts`), so the
 * server keeps answering while it runs, whatever it takes of memory is its
 * own, and all of it is given back when it ends. This side does the
 * analysis's I/O outside the machine: its lookups of known vulnerabilities
 * are asked here, through the same network path every other outbound request
 * takes.
 */

import { osvSource, type PipelineStage } from '@recurrsive/engine';
import type { AnalysisRequest, AnalysisResult, ServerMessage, WorkerMessage } from './analysis-messages.js';
import { jobEntry, runJob } from './jobs.js';

const JOB = jobEntry('analysis-worker');

/** The analysis `request` describes, beside the server; `onStage` hears its progress. */
export function analyzeBeside(request: AnalysisRequest, onStage: (stage: PipelineStage, detail: string) => void): Promise<AnalysisResult> {
  return runJob<AnalysisResult, WorkerMessage, ServerMessage>(JOB, request, 'The analysis', (message, answer) => {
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
