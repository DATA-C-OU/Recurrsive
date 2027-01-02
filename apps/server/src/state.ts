/**
 * @module server/state
 *
 * What the server holds of one project: its knowledge graph, its
 * opportunities, its last analysis and the runs before it, and the running
 * of an analysis from its start to its record.
 *
 * @packageDocumentation
 */

import * as path from 'node:path';
import { createGraphClient, type ExtendedGraphClient } from '#graph';
import { InvalidTransitionError, NothingToUndoError, OpportunityManager, OpportunityNotFoundError } from '#opportunities';
import { reasonOverAnalysis, type ReasoningInput } from '#reasoning';
import type { BriefSource } from '#reasoning';
import {
  describeCoverage, healthIndex, healthOfWeight, keepOpportunities, keepRun, ranInFull, reconcileScopeOf, scoreFindings, SEVERITY_WEIGHT, sizeFactor, storedCoverage, suppressionsSaid, userFactCacheFile,
  type AnalysisCoverage, type ProductionSignals, type SuppressionsSaid,
} from '#engine';
import { analyzeBeside } from './analysis-job.js';
import type { AnalysisRequest, AnalysisResult, RunGraph, ServedRun as PipelineRun } from './analysis-messages.js';
import { hasProductionSource, readProduction, summarizeRun, type ProductionRunSummary } from './production.js';
import { judgeRun, ruleFeedback, settleRun, CLOSED_STATUSES, type Outcome } from '#opportunities';
import { addToLedger, keptRuns } from './run-history.js';
import { getRuleConfig } from './rule-config.js';
import { analysedPathOfProject, upsertProjectForAnalysis, type ProjectRecord } from './project-records.js';
import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { getAnalysisSettings, type AnalysisSettings } from './analysis-settings.js';
import { serverModel } from './model.js';
import { budgetedAdapter } from './model-budget.js';
import type { PipelineStage } from '#engine';
import type {
  Finding,
  GateRulesInForce,
  Opportunity,
  ProjectBrief,
  ReasoningRecord,
  MaturityScore,
  ProjectInfo,
  ProjectFacts,
  OpportunityStatus,
  Severity,
} from '#core';
import { createLogger, generateId, nowISO, plural, type CodeSource, counted, Laps } from '#core';
import { emit, type WSEvent } from './events/bus.js';
import { store, storeFile } from './store.js';
import { keptCodeOf, saveKeptCode } from './kept-code.js';
import { keepStanding } from './standings.js';
import { askedByFolder, changedSince, folderOf, graphInFolder, keepHeld, keptIn, runsSince, settleFolder } from './personal.js';

const logger = createLogger({ context: { component: 'server:state' } });

// ---------------------------------------------------------------------------
// Persistent history helpers (backed by the KV store → PostgreSQL)
// ---------------------------------------------------------------------------

/**
 * A project's history. A store that cannot be read fails whoever asked, and
 * is never taken for a project without one: the next run would be saved over
 * every run before it.
 */
async function loadHistory(projectRoot: string): Promise<AnalysisHistoryEntry[]> {
  return (await store.get<AnalysisHistoryEntry[]>('analysis_history', projectRoot)) ?? [];
}

/** Persist analysis history to the store. */
async function saveHistory(projectRoot: string, history: AnalysisHistoryEntry[]): Promise<void> {
  try {
    await store.set('analysis_history', projectRoot, history);
  } catch (err) {
    logger.warn(`Failed to persist analysis history: ${err instanceof Error ? err.message : err}`);
  }
}

// ---------------------------------------------------------------------------
// Analysis status tracking
// ---------------------------------------------------------------------------

/** Phase of the analysis pipeline. */
export type AnalysisPhase =
  | 'idle'
  | 'collecting'
  | 'parsing'
  | 'analyzing'
  | 'reasoning'
  | 'complete'
  | 'error';

/** Real-time analysis status for the /api/v1/analysis/status endpoint. */
export interface AnalysisStatus {
  /** Current pipeline phase. */
  phase: AnalysisPhase;
  /** Progress percentage (0–100). */
  progress: number;
  /** Human-readable status message. */
  message: string;
  /** ISO-8601 timestamp of when analysis started. */
  startedAt: string | null;
  /** ISO-8601 timestamp of when analysis completed. */
  completedAt: string | null;
  /** Error message, if phase is 'error'. */
  error: string | null;
}

/** A run as it began: its id, and when (as a clock reading for its duration, and as the moment it is recorded under). */
interface RunStart {
  runId: string;
  start: number;
  startedAt: string;
}

/** How long after its last change a person's own folder is read. */
const FOLDER_SETTLES_MS = 250;

/** Open opportunities of an analysis: closed ones (validated, rejected, archived) stay in it for history. */
function openCount(cache: Pick<AnalysisCache, 'opportunities'>): number {
  return cache.opportunities.filter((o) => !CLOSED_STATUSES.has(o.status)).length;
}

/** What the reasoning step of a run did: explanations, the debate on their verdicts, the brief. */
export type ExplanationOutcome = ReasoningRecord;

interface AnalysisRun {
  /** Unique run identifier. */
  id: string;
  /** ISO-8601 timestamp of when the analysis started. */
  startedAt: string;
  /** ISO-8601 timestamp of when the analysis completed. */
  completedAt: string;
  /** Duration in milliseconds. */
  durationMs: number;
  /** Whether reasoning was included. */
  includeReasoning: boolean;
}

/** Lightweight snapshot of one open opportunity at the end of a run, for run-to-run diffs. */
export interface RunOpportunitySummary {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  occurrences: number;
  files: number;
}

/** A run that completed: what it found, and the health it scored. */
export interface SuccessfulRun extends AnalysisRun {
  status: 'success';
  error: null;
  /** Number of findings produced. */
  findingCount: number;
  /** Open opportunities after the run. */
  opportunityCount: number;
  /** Health score of this run. */
  healthScore: number;
  /** Findings per maturity dimension in this run (for trends). */
  dimensionCounts: Record<string, number>;
  /** Project analyzed (its analyzed path). */
  project: string;
  /** The commit analyzed, when the project is a git repository: which code the run speaks for. */
  commit?: string;
  /** The production metrics read for this run, when the project has a source. */
  production?: ProductionRunSummary;
  /** What the explanation step did in this run. */
  explanations: ExplanationOutcome;
  /** Locations taken out by suppressions written in the repository. */
  suppressed: number;
  /** What the run checked (see `AnalysisCache.coverage`). */
  coverage?: AnalysisCoverage;
  /** The code that made the run's findings (the engine's `engineVersion`); absent on a run from before it was recorded. */
  engineVersion?: string;
  /** Open opportunities left by this run, for item-by-item comparison with another run; absent on runs recorded before this existed. */
  opportunities?: RunOpportunitySummary[];
}

/** A run that did not complete, and why. */
export interface FailedRun extends AnalysisRun {
  status: 'error';
  error: string;
  findingCount: 0;
  opportunityCount: 0;
}

/** A single record in the analysis history. */
export type AnalysisHistoryEntry = SuccessfulRun | FailedRun;

/** Why a decision could not be made, or undone, on an opportunity. */
export type OpportunityRefusal = OpportunityNotFoundError | InvalidTransitionError | NothingToUndoError;

/** What came of a change asked of several opportunities. */
export interface Changed {
  changed: Opportunity[];
  refused: OpportunityRefusal[];
}

/** Cached results from the most recent analysis run. */
export interface AnalysisCache {
  /** The run that made it, by which the code kept with it is known as its own; absent on one stored before it was kept. */
  runId?: string;
  /** The engine that made this analysis (its `engineVersion`); absent on one cached before it was kept. */
  engineVersion?: string;
  /** The rules it ran on all they read: what one of them finds next and did not find here, the code added. Absent on one cached before it was kept. */
  ranInFull?: string[];
  /** Raw findings from analyzers. */
  findings: Finding[];
  /** Ranked opportunities from the deterministic pipeline (optionally with LLM explanations). */
  opportunities: Opportunity[];
  /** Outcome of the optional LLM explanation step. */
  explanations?: ExplanationOutcome;
  /** The model's brief of this analysis, while it still describes it (see `briefProject`). */
  brief?: ProjectBrief;
  /** The commit analyzed, when the repository is a git work tree. */
  commit?: string;
  /** ISO-8601 timestamp of when this cache was populated. */
  analyzedAt: string;
  /** Duration of the analysis in milliseconds. */
  durationMs: number;
  /** The production metrics read this result used (projects with a source). */
  production?: ProductionRunSummary;
  /** What suppressions written in the repository took out, those that matched nothing and those that cannot apply. */
  suppressions: SuppressionsSaid & { byRule: Record<string, number> };
  /** Inventory statistics of the analyzed repository (kept so metrics survive restarts). */
  stats: ProjectFacts['stats'];
  /**
   * What this analysis checked (rules run, analyzers failed or left out). Read
   * through `storedCoverage`: an analysis stored before it was recorded has none.
   */
  coverage?: AnalysisCoverage;
  /**
   * The gate rules in force for the project at this analysis: its own, read
   * from the analyzed commit, or the defaults. An analysis stored before the
   * gate has none, and is judged by the defaults.
   */
  gate?: GateRulesInForce;
}

// ---------------------------------------------------------------------------
// ServerState
// ---------------------------------------------------------------------------

/**
 * SQLite knowledge-graph file: GRAPH_DB_PATH, else next to the server store
 * (DATABASE_PATH's directory, default ./data/graph.db); in-memory for tests.
 */
export function graphDbPath(): string {
  if (process.env['GRAPH_DB_PATH']) return process.env['GRAPH_DB_PATH'];
  if (process.env['NODE_ENV'] === 'test') return ':memory:';
  const storePath = storeFile();
  return storePath === ':memory:' ? ':memory:' : path.join(path.dirname(storePath), 'graph.db');
}

/**
 * The knowledge graph of one project: `graphs/<hash of its path>.db` next to
 * GRAPH_DB_PATH (or the store), so every project keeps its own graph. That of
 * a person's own folder is in it (personal.ts).
 */
export function projectGraphPath(projectPath: string): string {
  const inFolder = graphInFolder(projectPath);
  if (inFolder) return inFolder;
  const base = graphDbPath();
  if (base === ':memory:') return base;
  const key = createHash('sha256').update(projectPath).digest('hex').slice(0, 16);
  return path.join(path.dirname(base), 'graphs', `${key}.db`);
}

/**
 * Where a project's files' facts are kept between analyses, beside its graph (`facts/<key>.json`); none when graphs are kept in memory.
 * Those of a person's own folder are where the command line keeps them: neither reads again what the other has.
 */
export function projectFactCachePath(projectPath: string): string | undefined {
  if (folderOf(projectPath)) return userFactCacheFile(projectPath);
  const graph = projectGraphPath(projectPath);
  if (graph === ':memory:') return undefined;
  return path.join(path.dirname(path.dirname(graph)), 'facts', `${path.basename(graph, '.db')}.json`);
}

/** The health index is the engine's (one formula for every surface). */
export { scoreFindings, dimensionScore, HEALTH_DIMENSIONS } from '#engine';

/**
 * Centralized state container for the Fastify API server.
 *
 * Lazily initializes the graph client and opportunity manager on first
 * use, and caches analysis results between API calls.
 */
export class ServerState {
  /** What the caller asked to analyze: the git URL, or the local path. */
  private repositoryRef: string | null = null;
  private graphClient: ExtendedGraphClient | null = null;
  private opportunityManager: OpportunityManager = new OpportunityManager();
  private projectPath: string | null = null;
  private projectInfo: ProjectInfo | null = null;
  private analysisCache: AnalysisCache | null = null;
  /** Facts from the most recent analysis (typed project model). */
  private lastExplanation: ExplanationOutcome = { requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 };
  private _analysisStatus: AnalysisStatus = {
    phase: 'idle',
    progress: 0,
    message: 'No analysis running',
    startedAt: null,
    completedAt: null,
    error: null,
  };
  private _analysisHistory: AnalysisHistoryEntry[] = [];
  private _analysisLock = false;

  /** The latest write of the project's results, asked for and not yet done: the next waits for it. */
  private saving: Promise<void> = Promise.resolve();
  /** The project record this state belongs to (null until registered). */
  private projectId: string | null = null;

  /** A person's own folder (personal.ts): its reading under way, and who says that it changed. */
  private taking: Promise<void> | null = null;
  private watched: FSWatcher | null = null;

  /** Broadcast an event about this project to WebSocket clients and listeners. */
  broadcast(event: WSEvent): void {
    emit({ ...event, project: { id: this.projectId, name: this.projectInfo?.name ?? (this.projectPath ? path.basename(this.projectPath) : 'unknown') } });
  }

  /**
   * Initialize the server state for a given project directory.
   *
   * Opens the persistent SQLite knowledge graph
   * and seeds an empty opportunity manager.
   *
   * @param projectPath - Absolute path to the project root.
   * @param projectName - Optional human-readable project name (defaults to path basename).
   * @throws {Error} If graph client creation fails.
   */
  async initialize(projectPath: string, projectName?: string, repository?: string): Promise<void> {
    logger.info(`Initializing server state for project: ${projectPath}`);

    this.projectPath = projectPath;
    this.repositoryRef = repository ?? projectPath;
    await settleFolder(projectPath, this.repositoryRef);

    const sqlitePath = projectGraphPath(projectPath);
    if (sqlitePath !== ':memory:') await mkdir(path.dirname(sqlitePath), { recursive: true });
    // Read on a thread of its own: a reading of a large graph takes seconds, and this thread answers everyone
    this.graphClient = await createGraphClient({ provider: 'sqlite', sqlitePath, ownThread: true });
    this.projectId = (await store.all<ProjectRecord>('projects')).find((p) => analysedPathOfProject(p) === projectPath)?.id ?? null;

    this.opportunityManager = new OpportunityManager();

    this.projectInfo = {
      name: projectName || path.basename(projectPath) || 'unknown',
      root_path: projectPath,
      languages: [],
      frameworks: [],
      ai_providers: [],
    };

    // Load persisted analysis history
    this._analysisHistory = await loadHistory(projectPath);
    if (this._analysisHistory.length > 0) {
      logger.info(`Loaded ${this._analysisHistory.length} historical analysis entries`);
    }

    // Restore analysis cache from store (survives restarts)
    const cachedAnalysis = await store.get<AnalysisCache>('analysis_cache', projectPath);
    if (cachedAnalysis) {
      this.analysisCache = cachedAnalysis;
      this.opportunityManager = new OpportunityManager(cachedAnalysis.opportunities);
      logger.info(`Restored analysis cache from database (${cachedAnalysis.findings.length} findings, ${cachedAnalysis.opportunities.length} opportunities)`);
    }

    await this.takeIn();
    logger.info('Server state initialized successfully');
  }

  /**
   * Read a person's own folder again when it holds something else than it did:
   * the project was analyzed in a terminal, or a decision was made there. Asked
   * before anything is read or decided here, and as soon as the folder says it
   * changed, for the pages that are open. While an analysis runs here, what it
   * leaves comes last.
   */
  takeIn(): Promise<void> {
    const folder = this.projectPath ? folderOf(this.projectPath) : undefined;
    if (!folder || this._analysisLock) return Promise.resolve();
    this.taking ??= this.take(folder).finally(() => { this.taking = null; });
    return this.taking;
  }

  private async take(folder: string): Promise<void> {
    this.watch(folder);
    const changed = await changedSince(this.projectPath!);
    if (!changed) return;
    const kept = await keptIn(folder);
    if (!kept) return; // being written: it is read whole when it says so again
    const before = this.analysisCache;
    const { results, summary, code } = kept;
    await keepHeld(this.projectPath!, changed.stamp);
    this.analysisCache = results;
    this.opportunityManager = new OpportunityManager(results.opportunities);
    this.lastExplanation = results.explanations ?? this.lastExplanation;
    this.projectInfo = { ...this.projectInfo!, languages: Object.keys(summary.languages), frameworks: summary.frameworks, ai_providers: summary.ai_providers };
    if (before?.runId !== results.runId) {
      if (code) await saveKeptCode(this.projectPath!, results.runId, code);
      await this.appendHistory(await runsSince(folder, this.projectPath!, this._analysisHistory));
      await this.recordLatest(results, summary);
    }
    await this.saveResults();
    this.announceTaken(before, results);
  }

  /** Pages that are open learn of what was done elsewhere as they do of what is done here. */
  private announceTaken(before: AnalysisCache | null, now: AnalysisCache & { runId: string }): void {
    if (!before) return;
    if (before.runId !== now.runId) return this.announceComplete(now, now.runId);
    const statuses = new Map(before.opportunities.map((o) => [o.id, o.status]));
    for (const { id, title, severity, status } of now.opportunities) {
      const from = statuses.get(id);
      if (from !== status) this.broadcast({ type: 'opportunity:updated', timestamp: nowISO(), data: { id, title, severity, from, to: status } });
    }
  }

  /** Be told when a folder changes, once it is there. Where the system tells nobody, it is found when the next page asks. */
  private watch(folder: string): void {
    if (this.watched) return;
    let told: NodeJS.Timeout | undefined;
    try {
      this.watched = watch(folder, { persistent: false }, () => {
        // A run writes several files: read once they are all there
        clearTimeout(told);
        told = setTimeout(() => { this.takeIn().catch((err: unknown) => logger.warn(`Could not read ${folder} again: ${err instanceof Error ? err.message : String(err)}`)); }, FOLDER_SETTLES_MS);
      });
      this.watched.on('error', () => this.unwatch());
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') logger.warn(`Nothing says when ${folder} changes: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private unwatch(): void {
    this.watched?.close();
    this.watched = null;
  }

  /** An analysis of this project is running: its worker writes the knowledge graph, which has one writer at a time. */
  get analysisRunning(): boolean {
    return this._analysisLock;
  }

  /**
   * Mark analysis as starting to prevent race conditions.
   *
   * This should be called synchronously in the route handler BEFORE
   * launching the async `runAnalysis()` call, so that a second concurrent
   * request sees the running state and returns 409.
   */
  markAnalysisStarting(message = 'Starting analysis…'): void {
    this._analysisStatus = {
      phase: 'collecting',
      progress: 0,
      message,
      startedAt: nowISO(),
      completedAt: null,
      error: null,
    };
  }

  /**
   * Mark analysis as failed. Called when pre-analysis steps
   * (clone, path validation, initialization) fail after markAnalysisStarting().
   */
  markAnalysisError(errorMessage: string): void {
    this._analysisStatus = {
      phase: 'error',
      progress: 0,
      message: errorMessage,
      startedAt: this._analysisStatus.startedAt,
      completedAt: nowISO(),
      error: errorMessage,
    };
  }

  /**
   * The reasoning step (one for every surface, `reasonOverAnalysis`): what
   * the model wrote for code or evidence that changed is dropped on every
   * run; when the run asks for it, every open opportunity is explained, its
   * verdicts are debated against more of the repository, and the analysis is
   * briefed, reusing what still stands. Requires a model (model.ts);
   * without it the analysis still completes and the run records why nothing
   * was written. The model is asked only within the day's budget
   * (`model-budget.ts`): past it, the remaining calls are not made and the
   * run records why. A failure never fails the analysis.
   */
  private async reason(
    opportunities: Opportunity[],
    facts: ReasoningInput['facts'],
    brief: Omit<BriefSource, 'opportunities'>,
    previousBrief: ProjectBrief | undefined,
    requested: boolean,
  ): Promise<{ opportunities: Opportunity[]; brief?: ProjectBrief }> {
    const progress = (stage: 'explaining' | 'debating' | 'briefing', done: number, of: number) => {
      const [detail, from, span] = stage === 'explaining'
        ? [`Explained ${counted(done)} of ${plural(of, 'open opportunity', 'open opportunities')}`, 80, 10]
        : stage === 'debating'
          ? [`Debating verdicts against more of the code: ${counted(done)} of ${plural(of, 'opportunity', 'opportunities')} done`, 90, 3]
          : ['Writing the brief of this analysis', 93, 0];
      this.updateStatus('reasoning', from + Math.round((span * done) / Math.max(1, of)), `${detail}…`);
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'reasoning', detail, phase: 'reasoning', done, total: of } });
    };
    // Every model call of the step goes through today's budget (LLM_DAILY_TOKENS)
    const configured = requested ? await serverModel() : null;
    const llm = configured ? { adapter: await budgetedAdapter(configured.adapter), model: configured.model } : null;
    if (llm) {
      const open = opportunities.filter((o) => !CLOSED_STATUSES.has(o.status)).length;
      this.updateStatus('reasoning', 80, `Explaining ${plural(open, 'open opportunity', 'open opportunities')}…`);
    }
    const result = await reasonOverAnalysis(
      { root: this.projectPath!, facts, opportunities, brief, ...(previousBrief ? { previousBrief } : {}) },
      { requested, llm, onProgress: progress, log: { info: (m) => logger.info(m), warn: (m) => logger.warn(m) } },
    );
    this.lastExplanation = result.record;
    return { opportunities: result.opportunities, ...(result.brief ? { brief: result.brief } : {}) };
  }

  /**
   * Run the full analysis pipeline on the current project.
   *
   * Executes: collect → parse → analyze → (optionally) reason.
   *
   * @param analyzerIds - Optional list of analyzer IDs to run (defaults to all).
   * @param includeReasoning - Whether to run the reasoning engine after analysis.
   * @returns The analysis cache with findings and opportunities.
   * @throws {Error} If the server is not initialized.
   */
  async runAnalysis(
    analyzerIds?: string[],
    includeReasoning?: boolean,
  ): Promise<AnalysisCache> {
    this.assertInitialized();

    // Prevent concurrent analysis runs
    if (this._analysisLock) {
      throw new Error('Analysis already in progress. Wait for the current run to complete.');
    }
    this._analysisLock = true;
    try {
      // Request values win, then those of a person's own folder; otherwise the admin-configured defaults apply. (A failure here is the caller's: no run began.)
      const defaults: AnalysisSettings = await getAnalysisSettings();
      await settleFolder(this.projectPath!, this.repositoryRef!);
      const asked = await askedByFolder(this.projectPath!);
      const analyzers = analyzerIds && analyzerIds.length > 0 ? analyzerIds : asked.analyzerIds ?? defaults.enabled_analyzers;
      const reasoning = includeReasoning ?? defaults.enable_reasoning ?? false;

      const started = this.announceStart(reasoning);
      try {
        // Each phase reads what the ones before it produced; nothing is visible as complete until all of it is stored
        const previousCache = this.analysisCache ?? (await store.get<AnalysisCache>('analysis_cache', this.projectPath!));
        const production = await this.productionEvidence();
        const record = this.projectId ? await store.get<ProjectRecord>('projects', this.projectId) : null;
        const lookup = { chosen: record?.lookupVulnerabilities ?? undefined, byDefault: defaults.lookup_vulnerabilities === true };
        const laps = new Laps();
        const { run, graph } = await this.runPipeline(laps, analyzers, previousCache?.opportunities ?? [], production.signals, {
          lookup, keepCode: defaults.keep_code !== false, isRead: reasoning && (await serverModel()) !== null, ...(asked.name ? { name: asked.name } : {}),
        });
        await this.storeGraph(run, graph);
        // Judged now, for the model to read what stands; and settled when the reading ends, by what was decided meanwhile
        const { scope, suppressedByRule } = reconcileScopeOf(run, previousCache?.suppressions.byRule ?? {}, previousCache?.engineVersion, previousCache?.ranInFull);
        const judged = judgeRun(this.latestOpportunities(previousCache), run.opportunities, nowISO(), scope);
        laps.begin('the explanations');
        const read = await this.readOpportunities(run, judged.opportunities, previousCache, reasoning);
        laps.begin('keeping the results');
        // From here to the run being the project's, nothing waits: no decision can fall between the two
        const settled = settleRun(judged, read.opportunities, this.latestOpportunities(previousCache));
        const cache = this.cacheOf(run, { ...read, opportunities: settled.opportunities }, suppressedByRule, production.summary, started);
        this.opportunityManager = new OpportunityManager(cache.opportunities);
        this.analysisCache = cache;
        await this.recordOutcomes(run, settled.outcomes);
        await this.keepInFolder(cache, run, graph, started, reasoning, settled.outcomes);
        await this.storeRun(cache, run, started, reasoning, production.summary);
        logger.info(`${this.projectInfo?.name ?? 'The project'} was analyzed in ${laps.said()}`);
        this.announceComplete(cache, started.runId);
        return cache;
      } catch (err) {
        await this.recordFailure(started, reasoning, err);
        throw err;
      }
    } finally {
      // Always release the analysis lock
      this._analysisLock = false;
    }
  }

  /** A run of a person's own folder is kept in it, as the command line keeps its own. */
  private async keepInFolder(cache: AnalysisCache, run: PipelineRun, graph: RunGraph, { runId, startedAt }: RunStart, wasRead: boolean, outcomes: readonly Outcome[]): Promise<void> {
    const folder = folderOf(this.projectPath!);
    if (!folder) return;
    await keepRun(folder, {
      id: runId, outcomes, opportunities: cache.opportunities,
      run: { ...run, startedAt, durationMs: cache.durationMs },
      graph: 'written' in graph ? graph.written : { entities: graph.entities.length, relationships: graph.relationships.length },
      ...(wasRead && cache.explanations ? { explanations: cache.explanations } : {}),
      ...(cache.brief ? { brief: cache.brief } : {}),
      ...(cache.production ? { production: cache.production } : {}),
    });
    await keepHeld(this.projectPath!);
    this.watch(folder);
  }

  /** A run begins: its id and start, said to whoever watches. */
  private announceStart(includeReasoning: boolean): RunStart {
    const started: RunStart = { runId: generateId(), start: Date.now(), startedAt: nowISO() };
    this._analysisStatus = {
      phase: 'collecting',
      progress: 0,
      message: 'Getting ready',
      startedAt: started.startedAt,
      completedAt: null,
      error: null,
    };
    this.broadcast({ type: 'analysis:started', timestamp: started.startedAt, data: { runId: started.runId, includeReasoning } });
    return started;
  }

  /** Runtime evidence: the project's production metrics, when it has a source (a failed read is recorded, never fatal). */
  private async productionEvidence(): Promise<{ summary?: ProductionRunSummary; signals: ProductionSignals | null }> {
    if (!this.projectId) return { signals: null };
    // Said only of a project that has a source of them: most have none, and nothing is read
    if (await hasProductionSource(this.projectId)) this.updateStatus('collecting', 5, 'Reading production metrics');
    const signals = await readProduction(this.projectId);
    return signals ? { summary: summarizeRun(signals), signals } : { signals: null };
  }

  /** The shared pipeline (facts → graph → analyzers → opportunities), its progress and its findings said as they come. */
  private async runPipeline(laps: Laps, analyzerIds: string[] | undefined, previous: readonly Opportunity[], signals: ProductionSignals | null, asked: Pick<AnalysisRequest, 'lookup' | 'keepCode' | 'isRead' | 'name'>): Promise<AnalysisResult> {
    const progressOf: Record<PipelineStage, number> = { extract: 10, graph: 35, analyze: 50, opportunities: 70 };
    const called: Record<PipelineStage, string> = { extract: 'reading the code and its history', graph: 'the graph', analyze: 'the rules', opportunities: 'the opportunities, and writing the graph' };
    laps.begin('starting');
    const ruleConfig = await getRuleConfig();
    // In a process of its own: the server keeps answering (its health check too) while a large repository is analyzed
    const graphFile = projectGraphPath(this.projectPath!);
    const result = await analyzeBeside({
      root: this.projectPath!,
      ...(analyzerIds && analyzerIds.length > 0 ? { analyzerIds } : {}),
      disabledRules: ruleConfig.disabled,
      ruleFeedback: ruleFeedback(previous),
      ...asked,
      signals,
      ...(projectFactCachePath(this.projectPath!) ? { factCacheFile: projectFactCachePath(this.projectPath!)! } : {}),
      // A graph in a file is written by the worker; one in memory lives on this thread and is written here
      ...(graphFile !== ':memory:' ? { graphFile } : {}),
    }, (stage, detail) => {
      const phase = stage === 'extract' || stage === 'graph' ? 'collecting' : 'analyzing';
      laps.begin(called[stage]);
      this.updateStatus(phase, progressOf[stage], detail);
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage, detail, phase } });
    });
    const { run, graph } = result;
    for (const failure of run.analyzers.failed) logger.warn(`Analyzer ${failure.id} failed: ${failure.error}`);
    for (const { file, reason } of run.coverage.unreadable?.files ?? []) logger.warn(`Not read: ${file}: ${reason}`);
    for (const finding of run.findings) {
      this.broadcast({
        type: 'analysis:finding',
        timestamp: nowISO(),
        data: { findingId: finding.id, title: finding.title, severity: finding.severity, category: finding.category, analyzer_id: finding.analyzer_id },
      });
    }
    logger.info(
      `Analysis: ${run.facts.stats.files} files, ${'written' in graph ? graph.written.entities : graph.entities.length} entities, ${run.findings.length} findings, ` +
      `${run.opportunities.length} opportunities (${run.analyzers.run.length} analyzers ran, ${run.analyzers.failed.length} failed)`,
    );
    return result;
  }

  /**
   * The knowledge graph holds what the code holds now (deterministic IDs:
   * upsert and prune: written by the worker into a graph file, here for a
   * graph kept in memory), and the project says what it is made of.
   */
  private async storeGraph(run: PipelineRun, graph: RunGraph): Promise<void> {
    if (!('written' in graph)) {
      this.updateStatus('analyzing', 75, 'Keeping the results');
      await this.graphClient!.syncSnapshot(`engine:${run.facts.name}`, graph.entities, graph.relationships);
    }
    this.projectInfo = {
      ...this.projectInfo!,
      languages: Object.keys(run.facts.languages),
      frameworks: run.facts.frameworks,
      ai_providers: run.facts.aiProviders,
    };
  }

  /** The project's opportunities as they are now, with every decision made on them: those of the analysis before until a run is done. */
  private latestOpportunities(previousCache: AnalysisCache | null | undefined): readonly Opportunity[] {
    return (this.analysisCache ?? previousCache)?.opportunities ?? [];
  }

  /** What the run verified (a fix, a fix that came back, what is no longer detected): each goes to the ledger, and is said. */
  private async recordOutcomes(run: PipelineRun, outcomes: readonly Outcome[]): Promise<void> {
    const observed = outcomes.filter((o) => o.kind !== 'new');
    await addToLedger(this.projectPath!, observed);
    for (const outcome of observed) {
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'outcome', ...outcome, ...(run.facts.commit ? { commit: run.facts.commit } : {}) } });
    }
  }

  /** The model's reading of the ranked opportunities and its brief, when asked for; what it wrote before is kept while it still holds. */
  private readOpportunities(run: PipelineRun, ranked: Opportunity[], previousCache: AnalysisCache | null | undefined, requested: boolean): Promise<{ opportunities: Opportunity[]; brief?: ProjectBrief }> {
    const index = healthIndex(run.findings, run.coverage);
    return this.reason(
      ranked,
      run.facts,
      {
        project: run.facts.name,
        findings: run.findings,
        health: {
          overall: index.overall,
          dimensions: index.dimensions,
          // Both over the size measured now, so the change says what the findings did
          ...(previousCache ? { previous: scoreFindings(previousCache.findings, run.coverage.productLines).overall } : {}),
          size: sizeFactor(run.coverage.productLines),
          ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
        },
        severityWeight: SEVERITY_WEIGHT,
        indexOfWeight: (weight: number) => healthOfWeight(weight, run.coverage.productLines),
      },
      previousCache?.brief,
      requested,
    );
  }

  /** What the run found and what was said of it, as it is served and stored. */
  private cacheOf(
    run: PipelineRun,
    read: { opportunities: Opportunity[]; brief?: ProjectBrief },
    suppressedByRule: Record<string, number>,
    production: ProductionRunSummary | undefined,
    started: RunStart,
  ): AnalysisCache {
    return {
      runId: started.runId,
      findings: run.findings,
      opportunities: read.opportunities,
      explanations: this.lastExplanation,
      ...(read.brief ? { brief: read.brief } : {}),
      analyzedAt: nowISO(),
      durationMs: Date.now() - started.start,
      engineVersion: run.engineVersion,
      ranInFull: ranInFull(run),
      ...(run.facts.commit ? { commit: run.facts.commit } : {}),
      stats: run.facts.stats,
      coverage: run.coverage,
      gate: run.gate,
      ...(production ? { production } : {}),
      suppressions: { ...suppressionsSaid(run.suppressions), byRule: suppressedByRule },
    };
  }

  /**
   * The project's results as they are when their turn to be written comes,
   * one write after the other: a run and the decisions made around it never
   * leave an older state in the store than the one being served.
   */
  private saveResults(): Promise<void> {
    const write = async (): Promise<void> => {
      const [results, analysedPath] = [this.analysisCache, this.projectPath];
      if (!results || !analysedPath) return;
      await store.set('analysis_cache', analysedPath, results);
      await keepStanding(analysedPath, results);
    };
    // A write that failed is told to whoever asked for it, and does not stop the next
    const mine = this.saving.then(write, write);
    this.saving = mine;
    return mine;
  }

  /**
   * Keep the run: in the store (so it survives a restart), on the project's
   * record and in its history. A run is said to be complete only after all
   * of it is stored.
   */
  private async storeRun(cache: AnalysisCache, run: PipelineRun, started: RunStart, includeReasoning: boolean, production: ProductionRunSummary | undefined): Promise<void> {
    // The project record for this repository; analyses started by URL or
    // path register one, so every analyzed repository appears in Projects.
    const project = await this.registered(run.facts);
    await saveKeptCode(this.projectPath!, started.runId, run.code);
    await this.saveResults();

    const completedAt = nowISO();
    const health = scoreFindings(cache.findings, cache.coverage?.productLines);
    await this.appendHistory([{
      id: started.runId,
      startedAt: started.startedAt,
      completedAt,
      durationMs: cache.durationMs,
      findingCount: cache.findings.length,
      opportunityCount: openCount(cache),
      healthScore: health.overall,
      dimensionCounts: health.counts,
      project: this.projectPath!,
      ...(cache.commit ? { commit: cache.commit } : {}),
      ...(production ? { production } : {}),
      suppressed: run.suppressions.applied.length,
      coverage: run.coverage,
      engineVersion: run.engineVersion,
      opportunities: cache.opportunities
        .filter((o) => !CLOSED_STATUSES.has(o.status))
        .map((o) => ({
          id: o.id,
          title: o.title,
          category: o.category,
          severity: o.severity,
          occurrences: o.locations.length,
          files: new Set(o.locations.map((l) => l.file)).size,
        })),
      explanations: this.lastExplanation,
      includeReasoning,
      status: 'success',
      error: null,
    }]);

    await this.recordResult(project, cache, completedAt);
    this.updateStatus('complete', 100, 'Analysis complete');
    this._analysisStatus.completedAt = completedAt;
  }

  /** The project's record, as the code it is made of says it is; registered when it has none. */
  private async registered(facts: Pick<ProjectFacts, 'languages' | 'frameworks'>): Promise<ProjectRecord> {
    const project = await upsertProjectForAnalysis({
      repository: this.repositoryRef ?? this.projectPath!,
      analysedPath: this.projectPath!,
      name: this.projectInfo?.name ?? path.basename(this.projectPath!),
      facts,
    });
    this.projectId = project.id;
    return project;
  }

  /** What the latest analysis found, on the project's record. */
  private async recordResult(project: ProjectRecord, cache: AnalysisCache, completedAt: string): Promise<void> {
    const { overall } = scoreFindings(cache.findings, cache.coverage?.productLines);
    try {
      await store.set('projects', project.id, { ...project, healthScore: overall, lastAnalysis: completedAt, lastFailure: null, engineVersion: cache.engineVersion, commit: cache.commit ?? null, asksOutside: (cache.coverage?.asked ?? []).length > 0, updatedAt: completedAt });
    } catch (err) {
      logger.warn(`Failed to update the project record after analysis: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** An analysis made elsewhere is the project's latest: its record says so. */
  private async recordLatest(results: AnalysisCache, facts: Pick<ProjectFacts, 'languages' | 'frameworks'>): Promise<void> {
    await this.recordResult(await this.registered(facts), results, results.analyzedAt);
  }

  /** More runs in the project's history, of which what {@link keptRuns} says is kept, saved. */
  private async appendHistory(entries: readonly AnalysisHistoryEntry[]): Promise<void> {
    this._analysisHistory = keptRuns([...this._analysisHistory, ...entries]);
    await saveHistory(this.projectPath!, this._analysisHistory);
  }

  /** The run is stored: say so, with what it found. */
  private announceComplete(cache: AnalysisCache, runId: string): void {
    this.broadcast({
      type: 'analysis:complete',
      timestamp: this._analysisStatus.completedAt ?? nowISO(),
      data: { runId, durationMs: cache.durationMs, findingCount: cache.findings.length, opportunityCount: openCount(cache) },
    });
  }

  /** An analysis that could not start (its repository was not fetched when its turn came): a failed run, as one that ran and failed is. */
  async recordNotStarted(startedAt: string, includeReasoning: boolean, err: unknown): Promise<void> {
    const start = Date.parse(startedAt);
    await this.recordFailure({ runId: generateId(), start, startedAt }, includeReasoning, err);
  }

  /** That its latest analysis failed, on the project's own record: a list of projects says it without opening any. */
  private async recordOnProject(error: string): Promise<void> {
    try {
      const project = this.projectId ? await store.get<ProjectRecord>('projects', this.projectId) : null;
      if (project) await store.set<ProjectRecord>('projects', project.id, { ...project, lastFailure: { at: nowISO(), error } });
    } catch (err) {
      logger.warn(`Could not record on the project that its analysis failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** A run that failed changes nothing but the status, the history and the project's record, which say that it failed and why. */
  private async recordFailure(started: RunStart, includeReasoning: boolean, err: unknown): Promise<void> {
    const errorMessage = err instanceof Error ? err.message : String(err);
    this._analysisStatus = {
      phase: 'error',
      progress: 0,
      message: `Analysis failed: ${errorMessage}`,
      startedAt: started.startedAt,
      completedAt: nowISO(),
      error: errorMessage,
    };
    await this.appendHistory([{
      id: started.runId,
      startedAt: started.startedAt,
      completedAt: nowISO(),
      durationMs: Date.now() - started.start,
      findingCount: 0,
      opportunityCount: 0,
      includeReasoning,
      status: 'error',
      error: errorMessage,
    }]);
    await this.recordOnProject(errorMessage);
    this.broadcast({ type: 'analysis:error', timestamp: nowISO(), data: { runId: started.runId, error: errorMessage } });
  }

  /**
   * Update analysis status and broadcast progress.
   *
   * @param phase - Current pipeline phase.
   * @param progress - Progress percentage (0–100).
   * @param message - Human-readable message.
   */
  private updateStatus(phase: AnalysisPhase, progress: number, message: string): void {
    this._analysisStatus.phase = phase;
    this._analysisStatus.progress = progress;
    this._analysisStatus.message = message;

    this.broadcast({
      type: 'analysis:progress',
      timestamp: nowISO(),
      data: { phase, progress, message },
    });
  }

  /**
   * Return the graph client instance.
   *
   * @returns The extended graph client.
   * @throws {Error} If the server has not been initialized.
   */
  /** The path analyzed for this project (its clone or its directory): what the analyses' queue knows it by. */
  get analysedPath(): string {
    this.assertInitialized();
    return this.projectPath!;
  }

  getGraph(): ExtendedGraphClient {
    this.assertInitialized();
    return this.graphClient!;
  }

  /**
   * Return the opportunity manager instance.
   *
   * @returns The opportunity manager.
   */
  getOpportunities(): OpportunityManager {
    return this.opportunityManager;
  }

  /**
   * Return the current project info.
   *
   * @returns Project metadata.
   * @throws {Error} If the server has not been initialized.
   */
  getProjectInfo(): ProjectInfo {
    this.assertInitialized();
    return this.projectInfo!;
  }

  /**
   * Return the path of the currently loaded project.
   *
   * @returns Absolute path string.
   * @throws {Error} If the server has not been initialized.
   */
  getProjectPath(): string {
    this.assertInitialized();
    return this.projectPath!;
  }

  /**
   * Return the cached analysis results, if any.
   *
   * @returns The analysis cache or null if no analysis has been run.
   */
  /** What was analyzed: the git URL, or the local path. */
  getRepository(): string {
    this.assertInitialized();
    return this.repositoryRef ?? this.projectPath!;
  }

  /** The project record this state belongs to, once registered by an analysis. */
  getProjectId(): string | null {
    return this.projectId;
  }

  /** Record a decision on one opportunity; what is refused is thrown. */
  async updateOpportunityStatus(id: string, status: OpportunityStatus, reason?: string, falsePositive?: boolean): Promise<Opportunity> {
    const { changed: [updated], refused: [no] } = await this.decide([id], status, reason, falsePositive);
    if (no) throw no;
    return updated!;
  }

  /** Record one decision on several opportunities. Those it cannot be made on are refused with why; the others are decided. */
  decide(ids: readonly string[], status: OpportunityStatus, reason?: string, falsePositive?: boolean): Promise<Changed> {
    return this.changeOpportunities(ids, (manager, id) => manager.updateStatus(id, status, reason, falsePositive === undefined ? {} : { falsePositive }), () => (reason ? { reason } : {}));
  }

  /** Undo the latest decision on each: it is again as it was before it. */
  undoDecisions(ids: readonly string[]): Promise<Changed> {
    // Told with when the decision was made: what follows a decision (an issue it opened) knows which one is gone
    return this.changeOpportunities(ids, (manager, id) => manager.undo(id), (before) => ({ undone: before?.before_decision?.at }));
  }

  /**
   * Change opportunities and persist them at once, so that they survive
   * restarts and carry over to the next analysis; then tell of each.
   */
  private async changeOpportunities(
    ids: readonly string[],
    change: (manager: OpportunityManager, id: string) => Opportunity,
    told: (before: Opportunity | undefined) => Record<string, unknown>,
  ): Promise<Changed> {
    this.assertInitialized();
    const manager = this.opportunityManager!;
    const changed = new Map<string, Opportunity>();
    const refused: OpportunityRefusal[] = [];
    const events: Array<Record<string, unknown>> = [];
    for (const id of new Set(ids)) {
      const before = manager.get(id);
      try {
        const after = change(manager, id);
        changed.set(id, after);
        events.push({ id, title: after.title, severity: after.severity, from: before?.status, to: after.status, ...told(before) });
      } catch (err) {
        if (!(err instanceof OpportunityNotFoundError || err instanceof InvalidTransitionError || err instanceof NothingToUndoError)) throw err;
        refused.push(err);
      }
    }
    if (this.analysisCache && changed.size > 0) {
      this.analysisCache = {
        ...this.analysisCache,
        opportunities: this.analysisCache.opportunities.map((o) => changed.get(o.id) ?? o),
      };
      await this.saveResults();
      const folder = folderOf(this.projectPath!);
      if (folder) {
        await keepOpportunities(folder, this.analysisCache.opportunities);
        await keepHeld(this.projectPath!);
      }
    }
    for (const data of events) this.broadcast({ type: 'opportunity:updated', timestamp: nowISO(), data });
    return { changed: [...changed.values()], refused };
  }

  getAnalysisCache(): AnalysisCache | null {
    return this.analysisCache;
  }

  /** Where the code of the latest analysis' results is: the lines kept with it, and the repository and commit they were read from. */
  async codeSource(): Promise<CodeSource> {
    return {
      kept: this.projectPath ? await keptCodeOf(this.projectPath, this.analysisCache?.runId) : null,
      repository: this.repositoryRef,
      commit: this.analysisCache?.commit,
    };
  }

  /**
   * Return the current analysis status.
   *
   * @returns Analysis status object.
   */
  getAnalysisStatus(): AnalysisStatus {
    return { ...this._analysisStatus };
  }

  /**
   * Return the analysis history.
   *
   * @returns Array of analysis history entries.
   */
  getAnalysisHistory(): AnalysisHistoryEntry[] {
    return [...this._analysisHistory];
  }


  /**
   * Health of the latest analysis, or null before the first one.
   *
   * overall = round(100 · e^(−w/200)), w = Σ severity weights of the findings
   * (critical 10, high 5, medium 2, low 0.5, info 0). Each dimension scores
   * round(100 · e^(−n/10)) for its n findings, and its trend compares n with
   * the previous successful run of the same project. A dimension none of whose
   * rules ran in this analysis has no score: it was not measured.
   * `coverage` is the analysis's record of what it checked, null for one
   * stored before that was recorded (scored then as every dimension counted).
   */
  getHealthScore(): { overall: number; dimensions: MaturityScore[]; coverage: AnalysisCoverage | null } | null {
    const cache = this.analysisCache;
    if (!cache) return null;
    const index = healthIndex(cache.findings, storedCoverage(cache.coverage));
    const runs = this._analysisHistory.filter((h): h is SuccessfulRun => h.status === 'success');
    const earlier = runs.length >= 2 ? runs[runs.length - 2]! : undefined;
    const dimensions: MaturityScore[] = index.dimensions.map((d) => {
      // A trend compares like with like: only when the dimension was measured both times
      const before = earlier && storedCoverage(earlier.coverage).dimensions[d.dimension].run > 0 ? earlier.dimensionCounts[d.dimension] ?? 0 : undefined;
      const measured = d.score !== null;
      const trend = !measured || before === undefined || before === d.findings ? 'stable' : d.findings < before ? 'improving' : 'declining';
      return {
        dimension: d.dimension,
        score: d.score,
        rules: d.rules,
        trend,
        evidence: measured
          ? [
              `${plural(d.findings, 'finding')} in ${d.dimension} from ${d.rules.run} of its ${plural(d.rules.total, 'rule')}`,
              before === undefined ? 'no earlier measurement to compare with' : `${before} in the previous run`,
            ]
          : [`Not measured: no rule of ${d.dimension} ran in this analysis (it has ${plural(d.rules.total, 'rule')})`],
        recommendations: d.findings > 0 ? [`Address the ${plural(d.findings, `${d.dimension} finding`)}`] : [],
      };
    });
    return { overall: index.overall, dimensions, coverage: cache.coverage ?? null };
  }

  /**
   * Check whether the server state has been initialized.
   *
   * @returns `true` if initialized with a project path.
   */
  isInitialized(): boolean {
    return this.graphClient !== null && this.projectPath !== null;
  }

  /**
   * Dispose of the server state, releasing all resources.
   */
  async dispose(): Promise<void> {
    // What was asked to be written is written; a write that failed was told to whoever asked for it
    this.unwatch();
    await this.taking?.catch(() => undefined);
    await this.saving.catch(() => undefined);
    if (this.graphClient) {
      await this.graphClient.dispose();
      this.graphClient = null;
    }
    this.opportunityManager = new OpportunityManager();
    this.projectPath = null;
    this.projectId = null;
    this.projectInfo = null;
    this.analysisCache = null;
    this._analysisStatus = {
      phase: 'idle',
      progress: 0,
      message: 'No analysis running',
      startedAt: null,
      completedAt: null,
      error: null,
    };
    this._analysisHistory = [];
    this._analysisLock = false;
    logger.info('Server state disposed');
  }

  /**
   * Assert that the server has been initialized.
   *
   * @throws {Error} If not initialized.
   */
  private assertInitialized(): void {
    if (!this.isInitialized()) {
      throw new Error('This project has not been analyzed yet.');
    }
  }
}
