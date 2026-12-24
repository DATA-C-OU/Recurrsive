/**
 * What the server thread and an analysis worker say to each other (see
 * `analysis-thread.ts`): the one contract both sides are typed by.
 */

import type { AdvisoryFact, Entity, LockedPackageFact, ProjectFacts, Relationship, RuleFeedback } from '@recurrsive/core';
import type { AnalysisRun, PipelineStage, ProductionSignals } from '@recurrsive/engine';

/** What an analysis is asked to do: only data, as a worker receives it. */
export interface AnalysisRequest {
  root: string;
  analyzerIds?: string[];
  disabledRules: string[];
  ruleFeedback: Record<string, RuleFeedback>;
  /** The lookup of known vulnerabilities: the project's choice, and the workspace's default. */
  lookup: { chosen: boolean | undefined; byDefault: boolean };
  /** Whether this server keeps the code results point at (the workspace's setting). */
  keepCode: boolean;
  /** The project's production metrics, when it has a source: the worker builds its impact estimators from them. */
  signals: ProductionSignals | null;
  /** Where the project's files' facts are kept between analyses (beside its knowledge graph); none when the graph is in memory. */
  factCacheFile?: string;
  /**
   * The project's knowledge graph file: the worker writes the run's snapshot
   * there itself, so the server thread never holds a write of the whole
   * graph. Absent for a graph kept in memory, which lives on the server
   * thread and is written there.
   */
  graphFile?: string;
}

/** An analysis as the server thread keeps it: the run without the graph's contents, and its facts without the calls, which it reads neither of. */
export type ServedRun = Omit<AnalysisRun, 'entities' | 'relationships' | 'facts'> & { facts: Omit<ProjectFacts, 'calls'> };

/** A run's knowledge graph: written by the worker into the project's graph file (how much of it), or handed to the server thread to write. */
export type RunGraph = { written: { entities: number; relationships: number } } | { entities: Entity[]; relationships: Relationship[] };

/** What an analysis gives back. */
export interface AnalysisResult {
  run: ServedRun;
  graph: RunGraph;
}

/** From the worker. */
export type WorkerMessage =
  | { type: 'stage'; stage: PipelineStage; detail: string }
  | { type: 'lookup'; id: number; packages: LockedPackageFact[] }
  | { type: 'done'; result: AnalysisResult }
  | { type: 'failed'; message: string };

/** To the worker: the answer to one of its lookups. */
export type ServerMessage =
  | { type: 'advisories'; id: number; advisories: AdvisoryFact[] }
  | { type: 'lookup-failed'; id: number; message: string };
