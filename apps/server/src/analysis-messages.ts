/**
 * What the server and the process of an analysis say to each other (see
 * `analysis-job.ts`): the one contract both sides are typed by.
 */

import type { AdvisoryFact, Entity, LockedPackageFact, ProjectFacts, Relationship, RuleFeedback } from '#core';
import type { AnalysisRun, PipelineStage, ProductionSignals } from '#engine';

/** What an analysis is asked to do: only data, as a worker receives it. */
export interface AnalysisRequest {
  root: string;
  /** What a person's own folder calls the project, as the command line does: its graph is filed under it. */
  name?: string;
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
  /** Whether a language model will read the results: it looks things up in the project's symbols and imports, which are sent for it alone. */
  isRead: boolean;
  /**
   * The project's knowledge graph file: the worker writes the run's snapshot
   * there itself, so the server thread never holds a write of the whole
   * graph. Absent for a graph kept in memory, which lives on the server
   * thread and is written there.
   */
  graphFile?: string;
}

/** What the server reads of a run's facts. All of them are hundreds of megabytes for a large project. */
export type ServedFacts = Pick<ProjectFacts, 'name' | 'commit' | 'stats' | 'languages' | 'frameworks' | 'aiProviders' | 'files' | 'packages'>;

/** An analysis as the server takes it: the run without the graph's contents, and of its facts what it reads; `symbols` and `imports` are empty unless a model is to read. */
export type ServedRun = Omit<AnalysisRun, 'entities' | 'relationships' | 'facts'> & { facts: ServedFacts & Pick<ProjectFacts, 'symbols' | 'imports'> };

/** A run's knowledge graph: written by the worker into the project's graph file (how much of it), or handed to the server thread to write. */
export type RunGraph = { written: { entities: number; relationships: number } } | { entities: Entity[]; relationships: Relationship[] };

/** What an analysis gives back. */
export interface AnalysisResult {
  run: ServedRun;
  graph: RunGraph;
}

/** From the analysis, before its end (job.ts has that). */
export type WorkerMessage =
  | { type: 'stage'; stage: PipelineStage; detail: string }
  | { type: 'lookup'; id: number; packages: LockedPackageFact[] };

/** To the analysis: the answer to one of its lookups. */
export type ServerMessage =
  | { type: 'advisories'; id: number; advisories: AdvisoryFact[] }
  | { type: 'lookup-failed'; id: number; message: string };
