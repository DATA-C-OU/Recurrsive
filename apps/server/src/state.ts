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
import { briefProject, briefStillStands, createLLMAdapter, explainOpportunities, defaultLLMModel, readSourceExcerpt, withoutStaleExplanations } from '@recurrsive/reasoning';
import type { BriefSource, LLMAdapter } from '@recurrsive/reasoning';
import { analyzeProject, describeCoverage, healthIndex, productionEstimators, scoreFindings, SEVERITY_HEALTH_POINTS, storedCoverage, type AnalysisCoverage, type SuppressedLocation } from '@recurrsive/engine';
import { readProduction, summarizeRun, type ProductionRunSummary } from './production.js';
import { reconcileOpportunities, ruleFeedback, rankOpportunities, CLOSED_STATUSES } from '@recurrsive/opportunities';
import type { Outcome } from '@recurrsive/opportunities';
import { getRuleConfig } from './rule-config.js';
import { cloneRoot, isWithin } from './security/paths.js';
import { explainCloneFailure, gitAuthEnv } from './git-credentials.js';
import { analysedPathOf, analysedPathOfProject, upsertProjectForAnalysis, type ProjectRecord } from './project-records.js';
import { createHash } from 'node:crypto';
import { access, mkdir, rm } from 'node:fs/promises';
import { getAnalysisSettings, type AnalysisSettings } from './analysis-settings.js';
import type { PipelineStage } from '@recurrsive/engine';
import type {
  Finding,
  Opportunity,
  ProjectBrief,
  MaturityScore,
  ProjectInfo,
  ProjectFacts,
  OpportunityStatus,
} from '@recurrsive/core';
import { createLogger, generateId, nowISO, plural } from '@recurrsive/core';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { store } from './store.js';
import { assertPublicUrl } from './security/outbound.js';

const execFileAsync = promisify(execFile);

const logger = createLogger({ context: { component: 'server:state' } });

/** The model the server is configured with (RECURRSIVE_LLM_*), or null when no key is set. */
function configuredModel(): { adapter: LLMAdapter; model: string } | null {
  const apiKey = process.env['RECURRSIVE_LLM_API_KEY'];
  if (!apiKey) return null;
  const provider = process.env['RECURRSIVE_LLM_PROVIDER'] ?? 'anthropic';
  const model = process.env['RECURRSIVE_LLM_MODEL'] || defaultLLMModel(provider);
  const adapter = createLLMAdapter({
    llm_provider: provider,
    llm_model: model,
    llm_api_key: apiKey,
    ...(process.env['RECURRSIVE_LLM_BASE_URL'] ? { llm_base_url: process.env['RECURRSIVE_LLM_BASE_URL'] } : {}),
    temperature: 0.2, // OpenAI-compatible providers only; Claude takes no sampling parameters
  });
  return { adapter, model };
}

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

/** What the explanation (reasoning) step of a run did. */
export interface ExplanationOutcome {
  /** Whether the run asked for explanations (the request, or the analysis default). */
  requested: boolean;
  /** Open opportunities the step covered (every one: decided opportunities are not asked about again). */
  considered: number;
  /** Written by the model in this run. */
  explained: number;
  /** Kept from an earlier run: the same input, so the model was not asked again. */
  reused: number;
  failed: number;
  /** Explanations dropped because what they described changed. */
  stale_dropped: number;
  /** The model that answered. */
  model?: string;
  /** Why the step did not run, or the first failure. */
  error?: string;
  /** Each opportunity left without an explanation by a failure, and why (the next run tries again). */
  failures?: Array<{ opportunity_id: string; error: string }>;
  /** Tokens the model was sent and wrote in this run, explanations and brief together (none when everything was reused). */
  usage?: { input_tokens: number; output_tokens: number };
  /** What happened to the analysis brief (requested runs only); `none` when no opportunity was open. */
  brief?: { status: 'written' | 'reused' | 'failed' | 'none'; error?: string };
}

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
  /** Project analysed (its analysed path). */
  project: string;
  /** The production metrics read for this run, when the project has a source. */
  production?: ProductionRunSummary;
  /** What the explanation step did in this run. */
  explanations: ExplanationOutcome;
  /** Locations taken out by suppressions written in the repository. */
  suppressed: number;
  /** What the run checked (see `AnalysisCache.coverage`). */
  coverage?: AnalysisCoverage;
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
  /** Raw findings from analyzers. */
  findings: Finding[];
  /** Ranked opportunities from the deterministic pipeline (optionally with LLM explanations). */
  opportunities: Opportunity[];
  /** Outcome of the optional LLM explanation step. */
  explanations?: ExplanationOutcome;
  /** The model's brief of this analysis, while it still describes it (see `briefProject`). */
  brief?: ProjectBrief;
  /** ISO-8601 timestamp of when this cache was populated. */
  /** The commit analysed, when the repository is a git work tree. */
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
  /** Inventory statistics of the analysed repository (kept so metrics survive restarts). */
  stats: ProjectFacts['stats'];
  /**
   * What this analysis checked (rules run, analyzers failed or left out). Read
   * through `storedCoverage`: an analysis stored before it was recorded has none.
   */
  coverage?: AnalysisCoverage;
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
  | 'opportunity:updated';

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
 * Uses shallow clone (--depth 50) to minimize disk usage and time.
 * Returns the local path where the repo was cloned.
 */
export async function cloneRepository(gitUrl: string, branch: string | null = null): Promise<string> {
  // Validate URL to prevent SSRF and injection
  if (/[\x00-\x1f\x7f]/.test(gitUrl)) {
    throw new Error('Git URL contains invalid control characters');
  }
  // Credentials never travel in the URL (it is logged and stored with the project);
  // private repositories use a per-host token from Settings → Repository access.
  if (/^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(gitUrl)) {
    throw new Error('Remove the credentials from the git URL; an admin can add a read-only token for its host under Settings → Repository access.');
  }
  await assertPublicUrl(gitUrl);

  // The directory each project is analysed in (one per repository and branch)
  const cloneDir = analysedPathOf(gitUrl, branch);

  // If directory already exists from a previous clone, remove it
  if (await exists(cloneDir)) {
    logger.info(`Removing previous clone at ${cloneDir}`);
    await rm(cloneDir, { recursive: true, force: true });
  }

  await mkdir(path.dirname(cloneDir), { recursive: true });

  logger.info(`Cloning ${gitUrl} → ${cloneDir} (shallow, depth=50)`);
  const startTime = Date.now();
  const authEnv = await gitAuthEnv(gitUrl); // its own errors are already actionable

  try {
    await execFileAsync(
      'git',
      [
        // https only (http when allowed), never file://, ssh://, ext:: …; no redirects to other hosts
        '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always',
        '-c', `protocol.http.allow=${process.env['NODE_ENV'] !== 'production' || process.env['OUTBOUND_ALLOW_HTTP'] === 'true' ? 'always' : 'never'}`,
        '-c', 'http.followRedirects=false',
        // Symbolic links are checked out as plain files holding their target, so nothing in a clone points outside it
        '-c', 'core.symlinks=false',
        'clone', '--depth', '50', '--single-branch', '--no-tags', ...(branch ? ['--branch', branch] : []), '--', gitUrl, cloneDir,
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

  return cloneDir;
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
  /** What the caller asked to analyse: the git URL, or the local path. */
  private repositoryRef: string | null = null;
  private graphClient: ExtendedGraphClient | null = null;
  private opportunityManager: OpportunityManager = new OpportunityManager();
  private projectPath: string | null = null;
  private projectInfo: ProjectInfo | null = null;
  private analysisCache: AnalysisCache | null = null;
  /** Facts from the most recent analysis (typed project model). */
  private lastFacts: ProjectFacts | null = null;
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
  getFacts(): ProjectFacts | null {
    return this.lastFacts;
  }

  /**
   * The explanation step. Explanations whose input changed are dropped on
   * every run (they may describe code that is gone); when explanations are
   * asked for, every open opportunity is explained, reusing those whose input
   * is unchanged. Requires RECURRSIVE_LLM_API_KEY; without it the analysis
   * still completes and the run records why no explanations were written.
   */
  private async explainOpportunities(opportunities: Opportunity[], requested: boolean): Promise<Opportunity[]> {
    const root = this.projectPath!;
    const excerpt = (file: string, line: number, endLine?: number) => readSourceExcerpt(root, file, line, endLine);
    const fresh = withoutStaleExplanations(opportunities, excerpt);
    const base = { requested, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: fresh.dropped };
    if (!requested) {
      this.lastExplanation = base;
      return fresh.opportunities;
    }
    const llm = configuredModel();
    if (!llm) {
      this.lastExplanation = { ...base, error: 'RECURRSIVE_LLM_API_KEY is not set' };
      logger.warn('Explanations requested but RECURRSIVE_LLM_API_KEY is not set');
      return fresh.opportunities;
    }
    const { adapter, model } = llm;
    const open = (o: Opportunity) => !CLOSED_STATUSES.has(o.status);
    const total = fresh.opportunities.filter(open).length;
    this.updateStatus('reasoning', 80, `Explaining ${total} open ${total === 1 ? 'opportunity' : 'opportunities'}…`);
    const result = await explainOpportunities(fresh.opportunities, adapter, {
      select: open,
      model,
      excerpt,
      onProgress: (done, of) => {
        const detail = `Explained ${done} of ${plural(of, 'open opportunity', 'open opportunities')}`;
        this.updateStatus('reasoning', 80 + Math.round((12 * done) / Math.max(1, of)), `${detail}…`);
        this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'reasoning', detail, phase: 'reasoning', done, total: of } });
      },
    });
    this.lastExplanation = {
      ...base,
      considered: total,
      explained: result.explained,
      reused: result.reused,
      failed: result.failed.length,
      ...(result.model ? { model: result.model } : {}),
      ...(result.failed[0] ? { error: result.failed[0].error } : {}),
      ...(result.failed.length > 0 ? { failures: result.failed.map((f) => ({ opportunity_id: f.opportunityId, error: f.error })) } : {}),
      ...(result.usage.prompt_tokens + result.usage.completion_tokens > 0
        ? { usage: { input_tokens: result.usage.prompt_tokens, output_tokens: result.usage.completion_tokens } }
        : {}),
    };
    for (const f of result.failed) logger.warn(`Explanation failed for ${f.opportunityId}: ${f.error}`);
    logger.info(
      `Explanations: ${result.explained} written, ${result.reused} reused, ${result.failed.length} failed, ${fresh.dropped} stale dropped ` +
      `(${result.usage.prompt_tokens} input and ${result.usage.completion_tokens} output tokens)`,
    );
    return result.opportunities;
  }

  /**
   * The brief step, after the explanations: the model reads the ranked open
   * opportunities, their explanations and the health index together. With
   * the step asked for, the brief is written, or reused while its input is
   * unchanged; without it, the previous brief is kept only while it still
   * describes this analysis. A failure never fails the analysis: the run
   * records why.
   */
  private async briefAnalysis(source: BriefSource, previous: ProjectBrief | undefined, requested: boolean): Promise<ProjectBrief | undefined> {
    const llm = requested ? configuredModel() : null;
    if (!llm) return previous && briefStillStands(previous, source) ? previous : undefined;
    this.updateStatus('reasoning', 93, 'Writing the brief of this analysis…');
    const result = await briefProject(source, llm.adapter, { model: llm.model, ...(previous ? { previous } : {}) });
    const status = result.brief ? (result.reused ? 'reused' : 'written') : result.error === 'no open opportunity to brief' ? 'none' : 'failed';
    const spent = result.usage.prompt_tokens + result.usage.completion_tokens;
    const before = this.lastExplanation.usage;
    this.lastExplanation = {
      ...this.lastExplanation,
      brief: { status, ...(status === 'failed' && result.error ? { error: result.error } : {}) },
      ...(spent > 0
        ? { usage: { input_tokens: (before?.input_tokens ?? 0) + result.usage.prompt_tokens, output_tokens: (before?.output_tokens ?? 0) + result.usage.completion_tokens } }
        : {}),
    };
    if (status === 'failed') logger.warn(`Brief failed: ${result.error}`);
    else logger.info(`Brief ${status} (${result.usage.prompt_tokens} input and ${result.usage.completion_tokens} output tokens)`);
    return result.brief ?? undefined;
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

    // Request values win; otherwise the admin-configured defaults apply.
    let defaults: AnalysisSettings;
    try {
      defaults = await getAnalysisSettings();
    } catch (err) {
      this._analysisLock = false;
      throw err;
    }
    if (!analyzerIds || analyzerIds.length === 0) analyzerIds = defaults.enabled_analyzers;
    includeReasoning = includeReasoning ?? defaults.enable_reasoning ?? false;

    const runId = generateId();
    const start = Date.now();
    const startedAt = nowISO();

    this._analysisStatus = {
      phase: 'collecting',
      progress: 0,
      message: 'Starting data collection…',
      startedAt,
      completedAt: null,
      error: null,
    };

    this.broadcast({
      type: 'analysis:started',
      timestamp: startedAt,
      data: {
        runId,
        includeReasoning: includeReasoning ?? false,
      },
    });

    try {
      // ── Shared pipeline: facts → graph → analyzers → opportunities ──────
      const progressOf: Record<PipelineStage, number> = { extract: 10, graph: 35, analyze: 50, opportunities: 70 };
      const previousCache = this.analysisCache ?? (await store.get<AnalysisCache>('analysis_cache', this.projectPath!));
      const previous = previousCache?.opportunities ?? [];
      const ruleConfig = await getRuleConfig();
      // Runtime evidence: the project's production metrics, when it has a source (a failed read is recorded, never fatal)
      let production: ProductionRunSummary | undefined;
      let estimators: ReturnType<typeof productionEstimators> = [];
      if (this.projectId) {
        this.updateStatus('collecting', 5, 'Reading production metrics…');
        const signals = await readProduction(this.projectId);
        if (signals) {
          production = summarizeRun(signals);
          estimators = productionEstimators(signals);
        }
      }
      const run = await analyzeProject(this.projectPath!, {
        estimators,
        ...(analyzerIds && analyzerIds.length > 0 ? { analyzerIds } : {}),
        disabledRules: ruleConfig.disabled,
        ruleFeedback: ruleFeedback(previous),
        onStage: (stage, detail) => {
          const phase = stage === 'extract' || stage === 'graph' ? 'collecting' : 'analyzing';
          this.updateStatus(phase, progressOf[stage], detail);
          this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage, detail, phase } });
        },
      });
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

      // ── Persist the knowledge graph (deterministic IDs: upsert + prune) ──
      this.updateStatus('analyzing', 75, 'Saving knowledge graph…');
      if (this.graphClient!.syncSnapshot) {
        await this.graphClient!.syncSnapshot(`engine:${run.facts.name}`, run.entities, run.relationships);
      } else {
        await this.graphClient!.clearAll();
        for (const entity of run.entities) await this.graphClient!.upsertEntity(entity);
        for (const rel of run.relationships) await this.graphClient!.upsertRelationship(rel);
      }

      this.projectInfo = {
        ...this.projectInfo!,
        languages: Object.keys(run.facts.languages),
        frameworks: run.facts.frameworks,
        ai_providers: run.facts.aiProviders,
      };
      this.lastFacts = run.facts;

      logger.info(
        `Analysis: ${run.facts.stats.files} files, ${run.entities.length} entities, ${run.findings.length} findings, ` +
        `${run.opportunities.length} opportunities (${run.analyzers.run.length} analyzers ran, ${run.analyzers.failed.length} failed)`,
      );

      const analysisResult = { findings: run.findings };
      // Verify outcomes: carry decisions over, validate what was fixed, reopen regressions.
      // Only rules that ran were checked, and suppressed locations are not fixes
      const suppressedByRule: Record<string, number> = {};
      for (const a of run.suppressions.applied) suppressedByRule[a.rule_id] = (suppressedByRule[a.rule_id] ?? 0) + 1;
      const reconciled = reconcileOpportunities(previous, run.opportunities, nowISO(), {
        rulesRun: new Set(run.rulesRun),
        suppressed: { before: previousCache?.suppressions.byRule ?? {}, after: suppressedByRule },
      });
      for (const outcome of reconciled.outcomes) {
        if (outcome.kind === 'new') continue;
        await store.append<Outcome & { project: string }>('outcomes', { ...outcome, project: this.projectPath! });
        this.broadcast({ type: 'analysis:progress', timestamp: nowISO(), data: { stage: 'outcome', ...outcome } });
      }
      await store.trim('outcomes', 10_000);
      const ranked = rankOpportunities(reconciled.opportunities);
      const opportunities: Opportunity[] = await this.explainOpportunities(ranked, includeReasoning ?? false);
      const index = healthIndex(run.findings, run.coverage);
      const brief = await this.briefAnalysis(
        {
          project: run.facts.name,
          opportunities,
          findings: run.findings,
          health: {
            overall: index.overall,
            dimensions: index.dimensions,
            ...(previousCache ? { previous: scoreFindings(previousCache.findings).overall } : {}),
            ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
          },
          severityPoints: SEVERITY_HEALTH_POINTS,
        },
        previousCache?.brief,
        includeReasoning ?? false,
      );

      // Seed the opportunity manager
      this.opportunityManager = new OpportunityManager(opportunities);

      const cache: AnalysisCache = {
        findings: analysisResult.findings,
        opportunities,
        explanations: this.lastExplanation,
        ...(brief ? { brief } : {}),
        analyzedAt: nowISO(),
        durationMs: Date.now() - start,
        ...(run.facts.commit ? { commit: run.facts.commit } : {}),
        stats: run.facts.stats,
        coverage: run.coverage,
        ...(production ? { production } : {}),
        suppressions: {
          applied: run.suppressions.applied,
          unused: run.suppressions.unused.map((u) => ({ rules: u.rules, reason: u.reason, at: `${u.loc.file}:${u.loc.line}` })),
          invalid: run.suppressions.invalid.map((i) => ({ at: `${i.loc.file}:${i.loc.line}`, text: i.text, problem: i.problem })),
          byRule: suppressedByRule,
        },
      };
      this.analysisCache = cache;

      // Find the matching project in the store using our path-matching logic
      // The project record for this repository; analyses started by URL or
      // path register one, so every analysed repository appears in Projects.
      const matchingProject = await upsertProjectForAnalysis({
        repository: this.repositoryRef ?? this.projectPath!,
        analysedPath: this.projectPath!,
        name: this.projectInfo?.name ?? path.basename(this.projectPath!),
        facts: run.facts,
      });
      this.projectId = matchingProject.id;

      // Persist analysis cache to database so it survives restarts
      await store.set('analysis_cache', this.projectPath!, cache);
      if (matchingProject) {
        await store.set('analysis_cache', matchingProject.id, cache);
        logger.info(`Persisted analysis cache under project ID: ${matchingProject.id}`);
      }

      const completedAt = nowISO();

      const health = scoreFindings(cache.findings);
      // Open opportunities: closed ones (validated, rejected, archived) stay in the cache for history
      const openOpportunities = cache.opportunities.filter((o) => !CLOSED_STATUSES.has(o.status)).length;
      this._analysisHistory.push({
        id: runId,
        startedAt,
        completedAt,
        durationMs: cache.durationMs,
        findingCount: cache.findings.length,
        opportunityCount: openOpportunities,
        healthScore: health.overall,
        dimensionCounts: health.counts,
        project: this.projectPath!,
        ...(production ? { production } : {}),
        suppressed: run.suppressions.applied.length,
        coverage: run.coverage,
        explanations: this.lastExplanation,
        includeReasoning: includeReasoning ?? false,
        status: 'success',
        error: null,
      });

      // Cap history at 100 entries to prevent unbounded growth
      if (this._analysisHistory.length > 100) {
        this._analysisHistory = this._analysisHistory.slice(-100);
      }

      // Persist history to disk
      await saveHistory(this.projectPath!, this._analysisHistory);
      if (matchingProject) {
        try {
          await saveHistory(matchingProject.id, this._analysisHistory);
        } catch (err) {
          logger.warn(`Could not save the history under the project id: ${err instanceof Error ? err.message : String(err)}`);
        }
      }


      // Record the result on the project
      try {
        await store.set('projects', matchingProject.id, {
          ...matchingProject,
          healthScore: health.overall,
          lastAnalysis: completedAt,
          updatedAt: completedAt,
        });
      } catch (err) {
        logger.warn(`Failed to update the project record after analysis: ${err instanceof Error ? err.message : String(err)}`);
      }

      // Complete only once everything is persisted, so a reader never sees a half-saved run
      this.updateStatus('complete', 100, 'Analysis complete');
      this._analysisStatus.completedAt = completedAt;
      this.broadcast({
        type: 'analysis:complete',
        timestamp: completedAt,
        data: {
          runId,
          durationMs: cache.durationMs,
          findingCount: cache.findings.length,
          opportunityCount: openOpportunities,
        },
      });

      return cache;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      this._analysisStatus = {
        phase: 'error',
        progress: 0,
        message: `Analysis failed: ${errorMessage}`,
        startedAt,
        completedAt: nowISO(),
        error: errorMessage,
      };

      this._analysisHistory.push({
        id: runId,
        startedAt,
        completedAt: nowISO(),
        durationMs: Date.now() - start,
        findingCount: 0,
        opportunityCount: 0,
        includeReasoning: includeReasoning ?? false,
        status: 'error',
        error: errorMessage,
      });

      // Cap history at 100 entries to prevent unbounded growth
      if (this._analysisHistory.length > 100) {
        this._analysisHistory = this._analysisHistory.slice(-100);
      }

      // Persist history to disk
      await saveHistory(this.projectPath!, this._analysisHistory);
      this.broadcast({
        type: 'analysis:error',
        timestamp: nowISO(),
        data: { runId, error: errorMessage },
      });

      throw err;
    } finally {
      // Always release the analysis lock
      this._analysisLock = false;

    }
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
  /** What was analysed: the git URL, or the local path. */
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
      // Both copies: the project's pages read the one under its ID
      await store.set('analysis_cache', this.projectPath!, this.analysisCache);
      if (this.projectId) await store.set('analysis_cache', this.projectId, this.analysisCache);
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
        level: d.level,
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
      throw new Error('This project has not been analysed yet.');
    }
  }
}
