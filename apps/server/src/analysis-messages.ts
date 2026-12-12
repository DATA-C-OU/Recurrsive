/**
 * What the server thread and an analysis worker say to each other (see
 * `analysis-thread.ts`): the one contract both sides are typed by.
 */

import type { AdvisoryFact, LockedPackageFact, RuleFeedback } from '@recurrsive/core';
import type { AnalysisRun, PipelineStage, ProductionSignals } from '@recurrsive/engine';

/** What an analysis is asked to do: only data, as a worker receives it. */
export interface AnalysisRequest {
  root: string;
  analyzerIds?: string[];
  disabledRules: string[];
  ruleFeedback: Record<string, RuleFeedback>;
  /** The lookup of known vulnerabilities: the project's choice, and the workspace's default. */
  lookup: { chosen: boolean | undefined; byDefault: boolean };
  /** The project's production metrics, when it has a source: the worker builds its impact estimators from them. */
  signals: ProductionSignals | null;
  /** Where the project's files' facts are kept between analyses (beside its knowledge graph); none when the graph is in memory. */
  factCacheFile?: string;
}

/** From the worker. */
export type WorkerMessage =
  | { type: 'stage'; stage: PipelineStage; detail: string }
  | { type: 'lookup'; id: number; packages: LockedPackageFact[] }
  | { type: 'done'; run: AnalysisRun }
  | { type: 'failed'; message: string };

/** To the worker: the answer to one of its lookups. */
export type ServerMessage =
  | { type: 'advisories'; id: number; advisories: AdvisoryFact[] }
  | { type: 'lookup-failed'; id: number; message: string };
