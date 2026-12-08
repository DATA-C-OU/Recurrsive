/**
 * @module @recurrsive/mcp/state
 *
 * Shared server state manager for the MCP server.
 *
 * Holds references to the knowledge graph client, opportunity manager,
 * and last analysis results so that tools and resources can access
 * shared state without global variables.
 *
 * @packageDocumentation
 */

import * as path from 'node:path';
import { createGraphClient, type ExtendedGraphClient } from '@recurrsive/graph';
import { CLOSED_STATUSES, OpportunityManager } from '@recurrsive/opportunities';
import { briefProject, briefStillStands, createLLMAdapter, explainOpportunities, defaultLLMModel, readSourceExcerpt, withoutStaleExplanations } from '@recurrsive/reasoning';
import type { BriefSource } from '@recurrsive/reasoning';
import { analyzeProject, describeCoverage, healthIndex, productionEstimators, readProductionMetrics, scoreFindings, SEVERITY_HEALTH_POINTS, type AnalysisCoverage, type ProductionSignals } from '@recurrsive/engine';
import type {
  Finding,
  Opportunity,
  ProjectBrief,
  ProjectInfo,
} from '@recurrsive/core';
import { createLogger, nowISO } from '@recurrsive/core';
import type { ReportInput } from '@recurrsive/presentation';

const logger = createLogger({ context: { component: 'mcp:state' } });

// ---------------------------------------------------------------------------
// Analysis result cache
// ---------------------------------------------------------------------------

/** Cached results from the most recent analysis run. */
export interface AnalysisCache {
  /** Raw findings from analyzers. */
  findings: Finding[];
  /** Ranked opportunities from the deterministic pipeline (with explanations when asked for). */
  opportunities: Opportunity[];
  /** What the explanation step did, when explanations were asked for. */
  explanations?: {
    explained: number;
    reused: number;
    failed: number;
    /** Open opportunities the step covered (every one). */
    considered: number;
    model?: string;
    error?: string;
    /** Each opportunity a failure left without an explanation, and why. */
    failures?: Array<{ opportunity_id: string; error: string }>;
    /** Tokens sent to and written by the model (explanations and brief). */
    usage?: { input_tokens: number; output_tokens: number };
    /** What happened to the brief; `none` when nothing was open. */
    brief?: { status: 'written' | 'reused' | 'failed' | 'none'; error?: string };
  };
  /** The model's brief of this analysis (where to start, likely noise, what drives the health index), while it still describes it. */
  brief?: ProjectBrief;
  /** ISO-8601 timestamp of when this cache was populated. */
  /** The commit analysed, when the project is a git work tree. */
  commit?: string;
  analyzedAt: string;
  /** Duration of the analysis in milliseconds. */
  durationMs: number;
  /** Locations suppressed in the repository (recurrsive-ignore, .recurrsiveignore), and suppressions to fix. */
  suppressions?: { applied: number; unused: string[]; invalid: string[] };
  /** The production metrics read for this run (metrics_url), when asked. */
  production?: ProductionSignals;
  /** What the analysis checked: rules run, analyzers that failed or were left out. */
  coverage: AnalysisCoverage;
}

// ---------------------------------------------------------------------------
// ServerState
// ---------------------------------------------------------------------------

/**
 * Centralized state container for the MCP server.
 *
 * Lazily initializes the graph client and opportunity manager on first
 * use, and caches analysis results between tool invocations.
 */
export class ServerState {
  private graphClient: ExtendedGraphClient | null = null;
  private opportunityManager: OpportunityManager | null = null;
  private projectPath: string | null = null;
  private projectInfo: ProjectInfo | null = null;
  private analysisCache: AnalysisCache | null = null;

  /**
   * Initialize the server state for a given project directory.
   *
   * Creates a SQLite-backed graph client and seeds an empty
   * opportunity manager.
   *
   * @param projectPath - Absolute path to the project root.
   * @throws {Error} If graph client creation fails.
   */
  async initialize(projectPath: string): Promise<void> {
    logger.info(`Initializing server state for project: ${projectPath}`);

    this.projectPath = projectPath;

    // Create an in-memory SQLite graph for the MCP session
    this.graphClient = await createGraphClient({
      provider: 'sqlite',
      sqlitePath: ':memory:',
      autoMigrate: true,
    });

    this.opportunityManager = new OpportunityManager();

    this.projectInfo = {
      name: path.basename(projectPath) || 'unknown',
      root_path: projectPath,
      languages: [],
      frameworks: [],
      ai_providers: [],
    };

    logger.info('Server state initialized successfully');
  }

  /**
   * Run the full analysis pipeline on the current project.
   *
   * Executes the shared pipeline (facts → graph → analyzers → ranked
   * opportunities) and optionally adds LLM explanations.
   *
   * @param analyzerIds - Optional list of analyzer IDs to run (defaults to all).
   * @param includeReasoning - Whether to run the reasoning engine after analysis.
   * @param metricsUrl - The deployment's Prometheus metrics, read first (token from RECURRSIVE_METRICS_TOKEN).
   * @returns The analysis cache with findings and opportunities.
   * @throws {Error} If the server is not initialized.
   */
  async runAnalysis(
    analyzerIds?: string[],
    includeReasoning?: boolean,
    metricsUrl?: string,
  ): Promise<AnalysisCache> {
    this.assertInitialized();

    const start = Date.now();
    logger.info('Starting analysis pipeline');

    const production = metricsUrl
      ? await readProductionMetrics(metricsUrl, { token: process.env['RECURRSIVE_METRICS_TOKEN'] || null })
      : undefined;
    const run = await analyzeProject(this.projectPath!, {
      ...(analyzerIds && analyzerIds.length > 0 ? { analyzerIds } : {}),
      estimators: productionEstimators(production),
    });
    for (const failure of run.analyzers.failed) logger.warn(`Analyzer ${failure.id} failed: ${failure.error}`);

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

    const analysisResult = { findings: run.findings };
    // Explanations of the previous run carry over while what they explain is unchanged
    const root = this.projectPath!;
    const excerpt = (file: string, line: number, endLine?: number) => readSourceExcerpt(root, file, line, endLine);
    const previous = new Map((this.analysisCache?.opportunities ?? []).flatMap((o) => (o.explanation ? [[o.id, o.explanation] as const] : [])));
    let opportunities: Opportunity[] = withoutStaleExplanations(
      run.opportunities.map((o) => (previous.has(o.id) ? { ...o, explanation: previous.get(o.id)! } : o)),
      excerpt,
    ).opportunities;
    let explanations: AnalysisCache['explanations'];
    let brief: ProjectBrief | undefined;
    const index = healthIndex(run.findings, run.coverage);
    const briefSource = (opps: Opportunity[]): BriefSource => ({
      project: run.facts.name,
      opportunities: opps,
      findings: run.findings,
      health: {
        overall: index.overall,
        dimensions: index.dimensions,
        ...(this.analysisCache ? { previous: scoreFindings(this.analysisCache.findings).overall } : {}),
        ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
      },
      severityPoints: SEVERITY_HEALTH_POINTS,
    });
    if (includeReasoning) {
      const apiKey = process.env['RECURRSIVE_LLM_API_KEY'];
      if (!apiKey) {
        throw new Error('include_reasoning requires RECURRSIVE_LLM_API_KEY (explanations are written by an LLM)');
      }
      const provider = process.env['RECURRSIVE_LLM_PROVIDER'] ?? 'anthropic';
      const model = process.env['RECURRSIVE_LLM_MODEL'] || defaultLLMModel(provider);
      const open = (o: Opportunity) => !CLOSED_STATUSES.has(o.status);
      const adapter = createLLMAdapter({
        llm_provider: provider, llm_model: model, llm_api_key: apiKey,
        ...(process.env['RECURRSIVE_LLM_BASE_URL'] ? { llm_base_url: process.env['RECURRSIVE_LLM_BASE_URL'] } : {}),
        temperature: 0.2, // OpenAI-compatible providers only
      });
      const result = await explainOpportunities(opportunities, adapter, { select: open, model, excerpt });
      for (const f of result.failed) logger.warn(`Explanation failed for ${f.opportunityId}: ${f.error}`);
      opportunities = result.opportunities;
      explanations = {
        considered: opportunities.filter(open).length, explained: result.explained, reused: result.reused, failed: result.failed.length,
        ...(result.model ? { model: result.model } : {}), ...(result.failed[0] ? { error: result.failed[0].error } : {}),
        ...(result.failed.length > 0 ? { failures: result.failed.map((f) => ({ opportunity_id: f.opportunityId, error: f.error })) } : {}),
      };
      // The brief reads the whole analysis: the ranked opportunities with their explanations and the health index
      const briefed = await briefProject(briefSource(opportunities), adapter, { model, ...(this.analysisCache?.brief ? { previous: this.analysisCache.brief } : {}) });
      if (briefed.error && briefed.brief === null) logger.warn(`Brief not written: ${briefed.error}`);
      brief = briefed.brief ?? undefined;
      const input = result.usage.prompt_tokens + briefed.usage.prompt_tokens;
      const output = result.usage.completion_tokens + briefed.usage.completion_tokens;
      explanations = {
        ...explanations,
        brief: { status: briefed.brief ? (briefed.reused ? 'reused' : 'written') : briefed.error === 'no open opportunity to brief' ? 'none' : 'failed', ...(briefed.brief === null && briefed.error && briefed.error !== 'no open opportunity to brief' ? { error: briefed.error } : {}) },
        ...(input + output > 0 ? { usage: { input_tokens: input, output_tokens: output } } : {}),
      };
    } else if (this.analysisCache?.brief && briefStillStands(this.analysisCache.brief, briefSource(opportunities))) {
      brief = this.analysisCache.brief; // still describes this analysis
    }

    // Seed the opportunity manager
    this.opportunityManager = new OpportunityManager(opportunities);

    const cache: AnalysisCache = {
      findings: analysisResult.findings,
      opportunities,
      ...(explanations ? { explanations } : {}),
      ...(brief ? { brief } : {}),
      suppressions: {
        applied: run.suppressions.applied.length,
        unused: run.suppressions.unused.map((u) => `${u.loc.file}:${u.loc.line}`),
        invalid: run.suppressions.invalid.map((i) => `${i.loc.file}:${i.loc.line}: ${i.problem}`),
      },
      analyzedAt: nowISO(),
      durationMs: Date.now() - start,
      ...(production ? { production } : {}),
      coverage: run.coverage,
      ...(run.facts.commit ? { commit: run.facts.commit } : {}),
    };
    this.analysisCache = cache;

    return cache;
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
   * @throws {Error} If the server has not been initialized.
   */
  getOpportunities(): OpportunityManager {
    this.assertInitialized();
    return this.opportunityManager!;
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
  /** The input of the one report (`@recurrsive/presentation`) of the latest analysis, or null before one. */
  reportInput(): ReportInput | null {
    const cache = this.analysisCache;
    if (!cache || !this.isInitialized()) return null;
    return {
      project: { name: this.getProjectInfo().name, commit: cache.commit ?? null },
      analyzedAt: cache.analyzedAt,
      findings: cache.findings,
      opportunities: this.getOpportunities().list(),
      coverage: cache.coverage,
      brief: cache.brief ?? null,
    };
  }

  getAnalysisCache(): AnalysisCache | null {
    return this.analysisCache;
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
    this.opportunityManager = null;
    this.projectPath = null;
    this.projectInfo = null;
    this.analysisCache = null;
    logger.info('Server state disposed');
  }

  /**
   * Assert that the server has been initialized.
   *
   * @throws {Error} If not initialized.
   */
  private assertInitialized(): void {
    if (!this.isInitialized()) {
      throw new Error(
        'Server not initialized. Run the "analyze_project" tool first ' +
        'with a project path to initialize the server.',
      );
    }
  }
}

/**
 * Singleton server state instance shared across all tool and resource
 * handlers in the MCP server.
 */
export const state = new ServerState();
