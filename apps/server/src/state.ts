/**
 * @module @recurrsive/server/state
 *
 * Shared server state manager for the Fastify API server.
 *
 * Holds references to the knowledge graph client, opportunity manager,
 * analysis status, and evolution timeline so that route handlers can
 * access shared state without global variables.
 *
 * @packageDocumentation
 */

import * as path from 'node:path';
import { createGraphClient, type ExtendedGraphClient } from '@recurrsive/graph';
import { OpportunityManager } from '@recurrsive/opportunities';
import { llmFromEnvironment, reasonOverAnalysis, type ReasoningInput } from '@recurrsive/reasoning';
import type { BriefSource, ReasoningRecord } from '@recurrsive/reasoning';
import { describeCoverage, reconcileScopeOf, healthIndex, healthOfPoints, scoreFindings, sizeFactor, SEVERITY_HEALTH_POINTS, storedCoverage, type AnalysisCoverage, type ProductionSignals, type SuppressedLocation } from '@recurrsive/engine';
import { analyzeInWorker } from './analysis-thread.js';
import type { AnalysisResult, RunGraph, ServedRun as PipelineRun } from './analysis-messages.js';
import { readProduction, summarizeRun, type ProductionRunSummary } from './production.js';
import { reconcileOpportunities, ruleFeedback, rankOpportunities, CLOSED_STATUSES } from '@recurrsive/opportunities';
import type { Outcome } from '@recurrsive/opportunities';
import { getRuleConfig } from './rule-config.js';
import { cloneRoot, isWithin } from './security/paths.js';
import { explainCloneFailure, gitAuthEnv } from './git-credentials.js';
import { analysedPathOf, analysedPathOfProject, gitUrlProblem, upsertProjectForAnalysis, type ProjectRecord } from './project-records.js';
import { createHash } from 'node:crypto';
import { access, lstat, mkdir, readdir, rm } from 'node:fs/promises';
import { getAnalysisSettings, type AnalysisSettings } from './analysis-settings.js';
import { budgetedAdapter } from './model-budget.js';
import { limit } from './config/limits.js';
import type { PipelineStage } from '@recurrsive/engine';
import type {
  Finding,
  GateRulesInForce,
  Opportunity,
  ProjectBrief,
  MaturityScore,
  ProjectInfo,
  ProjectFacts,
  OpportunityStatus,
} from '@recurrsive/core';
import { createLogger, generateId, HISTORY_DEFAULTS, nowISO, plural } from '@recurrsive/core';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { store } from './store.js';
import { assertPublicUrl } from './security/outbound.js';

const execFileAsync = promisify(execFile);

const logger = createLogger({ context: { component: 'server:state' } });

// ---------------------------------------------------------------------------
// Persistent history helpers (backed by the KV store → PostgreSQL)
// ---------------------------------------------------------------------------

/** Load analysis history from the store. Returns [] on any error. */
async function loadHistory(projectRoot: string): Promise<AnalysisHistoryEntry[]> {
  try {
    const entries = await store.get<AnalysisHistoryEntry[]>('analysis_history', projectRoot);
    return entries ?? [];
  } catch {
    return [];
  }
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

/** Runs a project's history keeps, the newest. */
export const MAX_HISTORY_ENTRIES = 100;

/** What one run of the shared pipeline returned. */

/** A run as it began: its id, and when (as a clock reading for its duration, and as the moment it is recorded under). */
interface RunStart {
  runId: string;
  start: number;
  startedAt: string;
}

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

/** Cached results from the most recent analysis run. */
export interface AnalysisCache {
  /** The engine that made this analysis (its `engineVersion`); absent on one cached before it was kept. */
  engineVersion?: string;
  /** Raw findings from analyzers. */
  findings: Finding[];
  /** Ranked opportunities from the deterministic pipeline (optionally with LLM explanations). */
  opportunities: Opportunity[];
  /** Outcome of the optional LLM explanation step. */
  explanations?: ExplanationOutcome;
  /** The model's brief of this analysis, while it still describes it (see `briefProject`). */
  brief?: ProjectBrief;
  /** ISO-8601 timestamp of when this cache was populated. */
  /** The commit analyzed, when the repository is a git work tree. */
  commit?: string;
  analyzedAt: string;
  /** Duration of the analysis in milliseconds. */
  durationMs: number;
  /** The production metrics read this result used (projects with a source). */
  production?: ProductionRunSummary;
  /** What suppressions written in the repository took out, those that matched nothing and those that cannot apply. */
  suppressions: {
    applied: SuppressedLocation[];
    unused: Array<{ rules: string[]; reason: string; at: string }>;
    invalid: Array<{ at: string; text: string; problem: string }>;
    byRule: Record<string, number>;
  };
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
// WebSocket event emitter type
// ---------------------------------------------------------------------------

/** WebSocket event types. */
export type WSEventType =
  | 'analysis:started'
  | 'analysis:progress'
  | 'analysis:finding'
  | 'analysis:complete'
  | 'analysis:error'
  | 'opportunity:updated'
  | 'opportunity:issue';

/** Shape of a WebSocket event payload. */
export interface WSEvent {
  type: WSEventType;
  timestamp: string;
  data: Record<string, unknown>;
  /** The project the event is about (its record id once registered). */
  project?: { id: string | null; name: string };
}

/** Callback for broadcasting WebSocket events. */
export type WSBroadcast = (event: WSEvent) => void;

let wsBroadcast: WSBroadcast | null = null;
const eventListeners = new Set<(event: WSEvent) => void>();

/** Set the WebSocket broadcast function (one for the whole server). */
export function setWSBroadcast(broadcast: WSBroadcast | null): void {
  wsBroadcast = broadcast;
}

/** Subscribe to every event any project emits (webhooks, notifications). Returns an unsubscribe function. */
export function onServerEvent(listener: (event: WSEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

/** Announce an event about a project that is not an analysis's own (an opportunity's issue changed, connections/issues.ts). */
export function announce(event: WSEvent): void {
  emit(event);
}

function emit(event: WSEvent): void {
  if (wsBroadcast) wsBroadcast(event);
  for (const listener of eventListeners) {
    try {
      listener(event);
    } catch (err) {
      logger.warn(`Event listener failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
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
  const storePath = process.env['DATABASE_PATH'] ?? './data/recurrsive.db';
  return storePath === ':memory:' ? ':memory:' : path.join(path.dirname(storePath), 'graph.db');
}

/**
 * The knowledge graph of one project: `graphs/<hash of its path>.db` next to
 * GRAPH_DB_PATH (or the store), so every project keeps its own graph.
 */
export function projectGraphPath(projectPath: string): string {
  const base = graphDbPath();
  if (base === ':memory:') return base;
  const key = createHash('sha256').update(projectPath).digest('hex').slice(0, 16);
  return path.join(path.dirname(base), 'graphs', `${key}.db`);
}

/** Where a project's files' facts are kept between analyses, beside its graph (`facts/<key>.json`); none when graphs are kept in memory. */
export function projectFactCachePath(projectPath: string): string | undefined {
  const graph = projectGraphPath(projectPath);
  if (graph === ':memory:') return undefined;
  return path.join(path.dirname(path.dirname(graph)), 'facts', `${path.basename(graph, '.db')}.json`);
}

/** Whether a path exists, without blocking the event loop. */
async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** Statuses that close an opportunity (kept for history, not counted as open). */

/** The health index is the engine's (one formula for every surface). */
export { scoreFindings, dimensionScore, HEALTH_DIMENSIONS } from '@recurrsive/engine';

// ---------------------------------------------------------------------------
// Cloning
// ---------------------------------------------------------------------------

/**
 * Clone a git repository to a temporary directory for analysis.
 *
 * The files of the commit analyzed, and the history the analysis reads
 * (HISTORY_DEFAULTS.maxCommits commits) without the contents of older
 * versions: a blobless clone holds commits and trees, which is what history
 * needs, and fetches no file but the checkout's.
 * Returns the local path where the repo was cloned. A checkout larger than
 * RECURRSIVE_MAX_REPOSITORY_FILES files or RECURRSIVE_MAX_REPOSITORY_MB
 * megabytes (without .git) is removed and refused ({@link RepositoryTooLargeError}).
 */
/** What makes a git address one the server may reach; throws saying which it is not. The same for a clone and for a question asked of a remote. */
async function assertReachableGitUrl(gitUrl: string): Promise<void> {
  // Validate URL to prevent SSRF and injection
  if (/[\x00-\x1f\x7f]/.test(gitUrl)) {
    throw new Error('Git URL contains invalid control characters');
  }
  // Credentials never travel in the URL (it is logged and stored with the project);
  // private repositories use a per-host token from Settings → Repository access.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(gitUrl)) {
    throw new Error('Remove the credentials from the git URL; an admin can add a read-only token for its host under Settings → Repository access.');
  }
  const problem = gitUrlProblem(gitUrl);
  if (problem) throw new Error(`The git URL ${problem}.`);
  await assertPublicUrl(gitUrl);
}

/** How git may reach a remote: https only (http when allowed), never file://, ssh://, ext:: …; no redirects to other hosts. */
function gitTransport(): string[] {
  return [
    '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always',
    '-c', `protocol.http.allow=${process.env['NODE_ENV'] !== 'production' || process.env['OUTBOUND_ALLOW_HTTP'] === 'true' ? 'always' : 'never'}`,
    '-c', 'http.followRedirects=false',
  ];
}

/** `<commit>\t<ref>` lines, as `ls-remote` and `for-each-ref` print them, by branch. */
function headsFrom(lines: string): Map<string, string> {
  return new Map(lines.split('\n').flatMap((line) => {
    const [commit, ref] = line.trim().split(/\s+/);
    return commit && ref ? [[ref, commit] as [string, string]] : [];
  }));
}

/**
 * The branches a repository has and the commit each is at: what tells one
 * repository from another, whatever its address. Of a git address, asked of
 * the remote under the protections of a clone; of a directory, read from it.
 */
export async function repositoryHeads(repository: string): Promise<Map<string, string>> {
  if (!/^(https?|git):\/\//i.test(repository)) {
    const { stdout } = await execFileAsync('git', ['-C', repository, 'for-each-ref', '--format=%(objectname)\t%(refname)', 'refs/heads'], { timeout: 30_000, maxBuffer: 10 * 1024 * 1024 });
    return headsFrom(stdout);
  }
  await assertReachableGitUrl(repository);
  const authEnv = await gitAuthEnv(repository);
  const { stdout } = await execFileAsync('git', [...gitTransport(), 'ls-remote', '--heads', '--', repository], {
    timeout: 30_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv },
  });
  return headsFrom(stdout);
}

/**
 * Whether a repository can be fetched as an analysis would fetch it, asked
 * of the remote now: an analysis that waits its turn clones later, and what
 * is wrong with its address is said when it is given.
 * @throws with the reason a clone would give, or that the branch is not there.
 */
export async function assertFetchable(gitUrl: string, branch: string | null): Promise<void> {
  let heads: Map<string, string>;
  try {
    heads = await repositoryHeads(gitUrl);
  } catch (err) {
    throw new Error(explainCloneFailure(gitUrl, err instanceof Error ? err.message : String(err)));
  }
  if (branch && !heads.has(`refs/heads/${branch}`)) throw new Error(`The repository has no branch "${branch}".`);
}

export async function cloneRepository(gitUrl: string, branch: string | null = null): Promise<string> {
  await assertReachableGitUrl(gitUrl);

  // The directory each project is analyzed in (one per repository and branch); never anything outside the clone root
  const cloneDir = analysedPathOf(gitUrl, branch);
  if (!isWithin(cloneRoot(), cloneDir) || cloneDir === cloneRoot()) {
    throw new Error(`Refusing to clone into ${cloneDir}: it is not inside the clone directory.`);
  }

  // If directory already exists from a previous clone, remove it
  if (await exists(cloneDir)) {
    logger.info(`Removing previous clone at ${cloneDir}`);
    await rm(cloneDir, { recursive: true, force: true });
  }

  await mkdir(path.dirname(cloneDir), { recursive: true });

  logger.info(`Cloning ${gitUrl} → ${cloneDir} (the last ${HISTORY_DEFAULTS.maxCommits} commits, without older file contents)`);
  const startTime = Date.now();
  const authEnv = await gitAuthEnv(gitUrl); // its own errors are already actionable

  try {
    await execFileAsync(
      'git',
      [
        ...gitTransport(),
        // Symbolic links are checked out as plain files holding their target, so nothing in a clone points outside it
        '-c', 'core.symlinks=false',
        'clone', '--filter=blob:none', '--depth', String(HISTORY_DEFAULTS.maxCommits), '--single-branch', '--no-tags', ...(branch ? ['--branch', branch] : []), '--', gitUrl, cloneDir,
      ],
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024, env: { ...process.env, ...authEnv } },
    );
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logger.info(`Clone completed in ${elapsed}s → ${cloneDir}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`Git clone failed: ${message}`);
    await rm(cloneDir, { recursive: true, force: true }).catch(() => undefined); // a timed-out clone leaves a partial checkout
    throw new Error(explainCloneFailure(gitUrl, message));
  }

  // A repository larger than the server analyses is removed before anything reads it
  const maxFiles = limit('maxRepositoryFiles');
  const maxMb = limit('maxRepositoryMb');
  const size = await measureCheckout(cloneDir, { files: maxFiles, bytes: maxMb * 1024 * 1024 });
  if (size.files > maxFiles || size.bytes > maxMb * 1024 * 1024) {
    await rm(cloneDir, { recursive: true, force: true }).catch(() => undefined);
    const over = size.files > maxFiles
      ? `more than ${maxFiles.toLocaleString('en-US')} file${maxFiles === 1 ? '' : 's'} (without .git), the most this server analyses (RECURRSIVE_MAX_REPOSITORY_FILES)`
      : `more than ${maxMb.toLocaleString('en-US')} MB of files (without .git), the most this server analyses (RECURRSIVE_MAX_REPOSITORY_MB)`;
    logger.warn(`Clone of ${gitUrl} removed: ${over}`);
    throw new RepositoryTooLargeError(`The repository has ${over}. Its clone was removed; an operator can raise the limit.`);
  }

  return cloneDir;
}

/** A clone larger than the server analyses (RECURRSIVE_MAX_REPOSITORY_FILES, RECURRSIVE_MAX_REPOSITORY_MB). */
export class RepositoryTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RepositoryTooLargeError';
  }
}

/**
 * The files of a checkout and their bytes, without `.git` at its root,
 * never following a symbolic link (a link counts as itself). Counting stops
 * as soon as either total passes `stopAt`: a repository far over the limit
 * is not walked to its end.
 */
export async function measureCheckout(dir: string, stopAt: { files: number; bytes: number }): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const pending = [dir];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (current === dir && entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
        continue;
      }
      files++;
      bytes += (await lstat(full)).size;
      if (files > stopAt.files || bytes > stopAt.bytes) return { files, bytes };
    }
  }
  return { files, bytes };
}

/**
 * Clean up a previously cloned repository.
 */
export async function removeClone(cloneDir: string): Promise<void> {
  if (isWithin(cloneRoot(), cloneDir) && cloneDir !== cloneRoot() && (await exists(cloneDir))) {
    try {
      await rm(cloneDir, { recursive: true, force: true });
      logger.info(`Cleaned up clone at ${cloneDir}`);
    } catch (err) {
      logger.warn(`Failed to clean up clone: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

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
  private lastFacts: PipelineRun['facts'] | null = null;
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
  /** The project record this state belongs to (null until registered). */
  private projectId: string | null = null;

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

    const provider = process.env['GRAPH_PROVIDER'] ?? 'sqlite';
    if (provider !== 'sqlite') {
      throw new Error(`GRAPH_PROVIDER=${provider} is not supported; the knowledge graph is stored in SQLite (GRAPH_DB_PATH)`);
    }
    const sqlitePath = projectGraphPath(projectPath);
    if (sqlitePath !== ':memory:') await mkdir(path.dirname(sqlitePath), { recursive: true });
    this.graphClient = await createGraphClient({ provider: 'sqlite', sqlitePath, autoMigrate: true });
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

    logger.info('Server state initialized successfully');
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
  markAnalysisStarting(): void {
    this._analysisStatus = {
      phase: 'collecting',
      progress: 0,
      message: 'Starting analysis…',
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

  /** Typed facts from the most recent analysis, or null before the first run. */
  getFacts(): PipelineRun['facts'] | null {
    return this.lastFacts;
  }

  /**
   * The reasoning step (one for every surface, `reasonOverAnalysis`): what
   * the model wrote for code or evidence that changed is dropped on every
   * run; when the run asks for it, every open opportunity is explained, its
   * verdicts are debated against more of the repository, and the analysis is
   * briefed, reusing what still stands. Requires RECURRSIVE_LLM_API_KEY;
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
        ? [`Explained ${done} of ${plural(of, 'open opportunity', 'open opportunities')}`, 80, 10]
        : stage === 'debating'
          ? [`Debating verdicts against more of the code: ${done} of ${plural(of, 'opportunity', 'opportunities')} done`, 90, 3]
          : ['Writing the brief of this analysis', 93, 0];
      this.updateStatus('reasoning', from + Math.round((span * done) / Math.max(1, of)), `${detail}…`);
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'reasoning', detail, phase: 'reasoning', done, total: of } });
    };
    // Every model call of the step goes through today's budget (RECURRSIVE_LLM_DAILY_TOKENS)
    const configured = requested ? llmFromEnvironment() : null;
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
      // Request values win; otherwise the admin-configured defaults apply. (A failure here is the caller's: no run began.)
      const defaults: AnalysisSettings = await getAnalysisSettings();
      const analyzers = analyzerIds && analyzerIds.length > 0 ? analyzerIds : defaults.enabled_analyzers;
      const reasoning = includeReasoning ?? defaults.enable_reasoning ?? false;

      const started = this.announceStart(reasoning);
      try {
        // Each phase reads what the ones before it produced; nothing is visible as complete until all of it is stored
        const previousCache = this.analysisCache ?? (await store.get<AnalysisCache>('analysis_cache', this.projectPath!));
        const production = await this.productionEvidence();
        const record = this.projectId ? await store.get<ProjectRecord>('projects', this.projectId) : null;
        const lookup = { chosen: record?.lookupVulnerabilities ?? undefined, byDefault: defaults.lookup_vulnerabilities === true };
        const { run, graph } = await this.runPipeline(analyzers, previousCache?.opportunities ?? [], production.signals, lookup);
        await this.storeGraph(run, graph);
        const outcomes = await this.recordOutcomes(run, previousCache);
        const read = await this.readOpportunities(run, outcomes.opportunities, previousCache, reasoning);
        const cache = this.cacheOf(run, read, outcomes.suppressedByRule, production.summary, started.start);
        await this.storeRun(cache, run, started, reasoning, production.summary);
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

  /** A run begins: its id and start, said to whoever watches. */
  private announceStart(includeReasoning: boolean): RunStart {
    const started: RunStart = { runId: generateId(), start: Date.now(), startedAt: nowISO() };
    this._analysisStatus = {
      phase: 'collecting',
      progress: 0,
      message: 'Starting data collection…',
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
    this.updateStatus('collecting', 5, 'Reading production metrics…');
    const signals = await readProduction(this.projectId);
    return signals ? { summary: summarizeRun(signals), signals } : { signals: null };
  }

  /** The shared pipeline (facts → graph → analyzers → opportunities), its progress and its findings said as they come. */
  private async runPipeline(analyzerIds: string[] | undefined, previous: readonly Opportunity[], signals: ProductionSignals | null, lookup: { chosen: boolean | undefined; byDefault: boolean }): Promise<AnalysisResult> {
    const progressOf: Record<PipelineStage, number> = { extract: 10, graph: 35, analyze: 50, opportunities: 70 };
    const ruleConfig = await getRuleConfig();
    // On its own thread: the server keeps answering (its health check too) while a large repository is analyzed
    const graphFile = projectGraphPath(this.projectPath!);
    const result = await analyzeInWorker({
      root: this.projectPath!,
      ...(analyzerIds && analyzerIds.length > 0 ? { analyzerIds } : {}),
      disabledRules: ruleConfig.disabled,
      ruleFeedback: ruleFeedback(previous),
      lookup,
      signals,
      ...(projectFactCachePath(this.projectPath!) ? { factCacheFile: projectFactCachePath(this.projectPath!)! } : {}),
      // A graph in a file is written by the worker; one in memory lives on this thread and is written here
      ...(graphFile !== ':memory:' ? { graphFile } : {}),
    }, (stage, detail) => {
      const phase = stage === 'extract' || stage === 'graph' ? 'collecting' : 'analyzing';
      this.updateStatus(phase, progressOf[stage], detail);
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage, detail, phase } });
    });
    const { run, graph } = result;
    for (const failure of run.analyzers.failed) logger.warn(`Analyzer ${failure.id} failed: ${failure.error}`);
    if (run.facts.stats.parseErrors.length > 0) {
      logger.warn(`${run.facts.stats.parseErrors.length} file(s) could not be parsed`);
    }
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
      this.updateStatus('analyzing', 75, 'Saving knowledge graph…');
      await this.graphClient!.syncSnapshot(`engine:${run.facts.name}`, graph.entities, graph.relationships);
    }
    this.projectInfo = {
      ...this.projectInfo!,
      languages: Object.keys(run.facts.languages),
      frameworks: run.facts.frameworks,
      ai_providers: run.facts.aiProviders,
    };
    this.lastFacts = run.facts;
  }

  /**
   * Verify outcomes against the previous run: decisions carry over, what was
   * fixed is validated, regressions reopen. Only rules that ran were checked,
   * and suppressed locations are not fixes. Each outcome goes to the ledger.
   */
  private async recordOutcomes(run: PipelineRun, previousCache: AnalysisCache | null | undefined): Promise<{ opportunities: Opportunity[]; suppressedByRule: Record<string, number> }> {
    const { scope, suppressedByRule } = reconcileScopeOf(run, previousCache?.suppressions.byRule ?? {}, previousCache?.engineVersion);
    const reconciled = reconcileOpportunities(previousCache?.opportunities ?? [], run.opportunities, nowISO(), scope);
    for (const outcome of reconciled.outcomes) {
      if (outcome.kind === 'new') continue;
      await store.append<Outcome & { project: string }>('outcomes', { ...outcome, project: this.projectPath! });
      this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'outcome', ...outcome, ...(run.facts.commit ? { commit: run.facts.commit } : {}) } });
    }
    await store.trim('outcomes', 10_000);
    return { opportunities: rankOpportunities(reconciled.opportunities), suppressedByRule };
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
        severityPoints: SEVERITY_HEALTH_POINTS,
        indexOfPoints: (points: number) => healthOfPoints(points, run.coverage.productLines),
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
    start: number,
  ): AnalysisCache {
    return {
      findings: run.findings,
      opportunities: read.opportunities,
      explanations: this.lastExplanation,
      ...(read.brief ? { brief: read.brief } : {}),
      analyzedAt: nowISO(),
      durationMs: Date.now() - start,
      engineVersion: run.engineVersion,
      ...(run.facts.commit ? { commit: run.facts.commit } : {}),
      stats: run.facts.stats,
      coverage: run.coverage,
      gate: run.gate,
      ...(production ? { production } : {}),
      suppressions: {
        applied: run.suppressions.applied,
        unused: run.suppressions.unused.map((u) => ({ rules: u.rules, reason: u.reason, at: `${u.loc.file}:${u.loc.line}` })),
        invalid: run.suppressions.invalid.map((i) => ({ at: `${i.loc.file}:${i.loc.line}`, text: i.text, problem: i.problem })),
        byRule: suppressedByRule,
      },
    };
  }

  /**
   * Keep the run: in memory, in the store (so it survives a restart), on the
   * project's record and in its history. A run is said to be complete only
   * after all of it is stored, so a reader never sees a half-saved one.
   */
  private async storeRun(cache: AnalysisCache, run: PipelineRun, started: RunStart, includeReasoning: boolean, production: ProductionRunSummary | undefined): Promise<void> {
    this.opportunityManager = new OpportunityManager(cache.opportunities);
    this.analysisCache = cache;

    // The project record for this repository; analyses started by URL or
    // path register one, so every analyzed repository appears in Projects.
    const project = await upsertProjectForAnalysis({
      repository: this.repositoryRef ?? this.projectPath!,
      analysedPath: this.projectPath!,
      name: this.projectInfo?.name ?? path.basename(this.projectPath!),
      facts: run.facts,
    });
    this.projectId = project.id;
    await store.set('analysis_cache', this.projectPath!, cache);

    const completedAt = nowISO();
    const health = scoreFindings(cache.findings, cache.coverage?.productLines);
    await this.appendHistory({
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
      explanations: this.lastExplanation,
      includeReasoning,
      status: 'success',
      error: null,
    });
    try {
      await saveHistory(project.id, this._analysisHistory);
    } catch (err) {
      logger.warn(`Could not save the history under the project id: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Record the result on the project
    try {
      await store.set('projects', project.id, { ...project, healthScore: health.overall, lastAnalysis: completedAt, engineVersion: run.engineVersion, updatedAt: completedAt });
    } catch (err) {
      logger.warn(`Failed to update the project record after analysis: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.updateStatus('complete', 100, 'Analysis complete');
    this._analysisStatus.completedAt = completedAt;
  }

  /** One more run in the project's history (the newest `MAX_HISTORY_ENTRIES` are kept), saved. */
  private async appendHistory(entry: AnalysisHistoryEntry): Promise<void> {
    this._analysisHistory.push(entry);
    if (this._analysisHistory.length > MAX_HISTORY_ENTRIES) {
      this._analysisHistory = this._analysisHistory.slice(-MAX_HISTORY_ENTRIES);
    }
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

  /** A run that failed changes nothing but the status and the history, which say that it failed and why. */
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
    await this.appendHistory({
      id: started.runId,
      startedAt: started.startedAt,
      completedAt: nowISO(),
      durationMs: Date.now() - started.start,
      findingCount: 0,
      opportunityCount: 0,
      includeReasoning,
      status: 'error',
      error: errorMessage,
    });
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

  /** Where the project's knowledge graph is: its file, which a worker can write, or the graph this thread holds in memory. */
  graphLocation(): { file: string } | { client: ExtendedGraphClient } {
    const file = this.projectPath ? projectGraphPath(this.projectPath) : ':memory:';
    return file === ':memory:' ? { client: this.getGraph() } : { file };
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
  /**
   * Record a decision on an opportunity and persist it, so it survives
   * restarts and carries over to the next analysis.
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

  async updateOpportunityStatus(id: string, status: OpportunityStatus, reason?: string, falsePositive?: boolean): Promise<Opportunity> {
    this.assertInitialized();
    const previousStatus = this.opportunityManager!.get(id)?.status;
    const updated = this.opportunityManager!.updateStatus(id, status, reason, falsePositive === undefined ? {} : { falsePositive });
    this.broadcast({
      type: 'opportunity:updated',
      timestamp: nowISO(),
      data: { id, title: updated.title, severity: updated.severity, from: previousStatus, to: status, ...(reason ? { reason } : {}) },
    });
    if (this.analysisCache) {
      this.analysisCache = {
        ...this.analysisCache,
        opportunities: this.analysisCache.opportunities.map((o) => (o.id === id ? updated : o)),
      };
      await store.set('analysis_cache', this.projectPath!, this.analysisCache);
    }
    return updated;
  }

  getAnalysisCache(): AnalysisCache | null {
    return this.analysisCache;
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
