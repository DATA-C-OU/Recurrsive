/**
 * @module mcp/state
 *
 * Shared server state manager for the MCP server.
 *
 * Holds references to the knowledge graph client, opportunity manager,
 * and last analysis results so that tools and resources can access
 * shared state without global variables.
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { createGraphClient, type ExtendedGraphClient } from '#graph';
import { OpportunityManager, rankOpportunities, reconcileOpportunities, type Outcome } from '#opportunities';
import { modelHere, reasonOverAnalysis } from '#reasoning';
import { analyzeProject, outputDirectoryOf, ranInFull, readStoredAnalysis, reconcileScopeOf, userFactCacheFile, describeCoverage, evaluateGate, healthIndex, healthOfWeight, productionEstimators, projectInbox, readProductionMetrics, scoreFindings, sizeFactor, SEVERITY_WEIGHT, type AnalysisCoverage, type ProductionSignals, type ProjectInbox } from '#engine';
import type {
  Finding,
  GateRulesInForce,
  GateVerdict,
  Opportunity,
  ProjectBrief,
  ProjectInfo,
} from '#core';
import { PRODUCT, createLogger, nowISO, type KeptCode, type ReasoningRecord } from '#core';
import type { ReportInput } from '#presentation';

const logger = createLogger({ context: { component: 'mcp:state' } });

// ---------------------------------------------------------------------------
// Analysis result cache
// ---------------------------------------------------------------------------

/** Cached results from the most recent analysis run. */
export interface AnalysisCache {
  /** Raw findings from analyzers. */
  findings: Finding[];
  /** Ranked opportunities from the deterministic pipeline (with explanations when asked for), with the decisions and outcomes the analysis before leaves them. */
  opportunities: Opportunity[];
  /**
   * What this analysis shows against the one before: what was fixed, what came back, what is new. With where the
   * one before was read: the record `analyze` keeps in the project's directory, or this session's own
   * previous analysis. Absent when there was none to compare with.
   */
  since?: { outcomes: Outcome[]; before: 'directory' | 'session' };
  /** The engine that made this analysis (its `engineVersion`), and the locations each rule had suppressed: what the next one compares with. */
  engineVersion?: string;
  suppressedByRule?: Record<string, number>;
  /** The rules it ran on all they read: what one of them finds next and did not find here, the code added. */
  ranInFull?: string[];
  /** What the reasoning step did (explanations, the debate on their verdicts, the brief), when it was asked for. */
  explanations?: ReasoningRecord;
  /** The model's brief of this analysis (where to start, likely noise, what drives the health index), while it still describes it. */
  brief?: ProjectBrief;
  /** The commit analyzed, when the project is a git work tree. */
  commit?: string;
  /** ISO-8601 timestamp of when this cache was populated. */
  analyzedAt: string;
  /** When the analysis started: what it closed is dated then. */
  startedAt: string;
  /** Duration of the analysis in milliseconds. */
  durationMs: number;
  /** Locations suppressed in the repository (the ignore marker, the ignore file), and suppressions to fix. */
  suppressions?: { applied: number; unused: string[]; invalid: string[] };
  /** The production metrics read for this run (metrics_url), when asked. */
  production?: ProductionSignals;
  /** What the analysis checked: rules run, analyzers that failed or were left out. */
  coverage: AnalysisCoverage;
  /** The gate rules in force for the project: its own, read from its configuration, or the defaults. */
  gate: GateRulesInForce;
  /** The lines of code the results point at. */
  code: KeptCode;
}

/** Whether a directory is in a git repository: it, or one above it, holds `.git` (a file, in a worktree or a submodule). */
function inRepository(directory: string): boolean {
  const above = path.dirname(directory);
  return existsSync(path.join(directory, '.git')) || (above !== directory && inRepository(above));
}

/** What an analysis is asked: of which directory, and how. */
export interface AnalysisAsked {
  /** The directory; left out, the one these tools work in (`ServerState.directory`). */
  path?: string;
  /** The analyzers to run (default: all). */
  analyzers?: string[];
  /** Whether a model explains the opportunities and writes the brief. */
  reasoning?: boolean;
  /** The deployment's Prometheus metrics, read first (token from METRICS_TOKEN). */
  metricsUrl?: string;
  /** Ask osv.dev about what the lockfiles install; left out, the project's configuration decides. */
  lookupVulnerabilities?: boolean;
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
  /** The analysis being made, which every question asked meanwhile waits for. */
  private underway: Promise<AnalysisCache> | null = null;

  /** @param startedIn - The directory the program was started in: an agent starts it where it works. */
  constructor(private readonly startedIn: string = process.cwd()) {}

  /**
   * The directory these tools work in when none is named: the one analyzed in this session, else the one the
   * program was started in when that is in a git repository. An agent's program can also start in a home directory
   * or at the root of the disk, which nobody means by "here": then a path is asked for.
   */
  directory(): string {
    if (this.isInitialized()) return this.projectPath!;
    if (!inRepository(this.startedIn)) throw new Error(`Give the path of the project: this program was started in ${this.startedIn}, which is not in a git repository.`);
    return this.startedIn;
  }

  /** Analyze a directory. One analysis is made at a time: what is asked meanwhile waits for it and reads it. */
  analyze(asked: AnalysisAsked = {}): Promise<AnalysisCache> {
    const before = this.underway;
    const run = (async () => {
      await before?.catch(() => undefined); // its own caller is told how it failed
      const directory = asked.path === undefined ? this.directory() : path.resolve(asked.path);
      if (!this.isInitialized() || this.projectPath !== directory) {
        await this.dispose();
        await this.initialize(directory);
      }
      return this.runAnalysis(asked.analyzers, asked.reasoning, asked.metricsUrl, asked.lookupVulnerabilities);
    })();
    this.underway = run;
    const over = (): void => { if (this.underway === run) this.underway = null; };
    run.then(over, over);
    return run;
  }

  /**
   * The analysis a question is answered from: the one being made, the latest of this session, or, before any, one
   * made now of the directory these tools work in. That one was not asked for by name, so it sends nothing out:
   * the vulnerability lookup a project's configuration turns on waits for `analyze_here`.
   */
  async analyzed(): Promise<AnalysisCache> {
    const underway = this.underway;
    // One that fails leaves the analysis before it standing
    if (underway) return underway.catch((error: unknown) => { if (this.isInitialized()) return this.analysisCache!; throw error; });
    return this.isInitialized() ? this.analysisCache! : this.analyze({ lookupVulnerabilities: false });
  }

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
   * @param metricsUrl - The deployment's Prometheus metrics, read first (token from METRICS_TOKEN).
   * @param lookupVulnerabilities - Ask osv.dev about what the lockfiles install; left out, the project's configuration decides.
   * @returns The analysis cache with findings and opportunities.
   * @throws {Error} If the server is not initialized.
   */
  async runAnalysis(
    analyzerIds?: string[],
    includeReasoning?: boolean,
    metricsUrl?: string,
    lookupVulnerabilities?: boolean,
  ): Promise<AnalysisCache> {
    this.assertInitialized();

    const start = Date.now();
    logger.info('Starting analysis pipeline');

    const production = metricsUrl
      ? await readProductionMetrics(metricsUrl, { token: process.env[PRODUCT.setting('METRICS_TOKEN')] || null })
      : undefined;
    const run = await analyzeProject(this.projectPath!, {
      ...(analyzerIds && analyzerIds.length > 0 ? { analyzerIds } : {}),
      estimators: productionEstimators(production),
      ...(lookupVulnerabilities !== undefined ? { vulnerabilities: lookupVulnerabilities } : {}),
      factCacheFile: userFactCacheFile(this.projectPath!),
    });
    for (const failure of run.analyzers.failed) logger.warn(`Analyzer ${failure.id} failed: ${failure.error}`);

    await this.graphClient!.syncSnapshot(`engine:${run.facts.name}`, run.entities, run.relationships);
    this.projectInfo = {
      ...this.projectInfo!,
      languages: Object.keys(run.facts.languages),
      frameworks: run.facts.frameworks,
      ai_providers: run.facts.aiProviders,
    };

    const analysisResult = { findings: run.findings };
    const { compared, since, suppressedByRule } = await this.compareWithBefore(run);
    // What the model wrote for the previous run carries over while what it describes is unchanged (reasonOverAnalysis drops the rest)
    const previous = new Map((this.analysisCache?.opportunities ?? []).map((o) => [o.id, { ...(o.explanation ? { explanation: o.explanation } : {}), ...(o.readings ? { readings: o.readings } : {}) }]));
    const carried = compared.map((o) => (o.explanation ? o : { ...o, ...previous.get(o.id) }));
    const index = healthIndex(run.findings, run.coverage);
    const llm = includeReasoning ? await modelHere() : null;
    if (includeReasoning && !llm) {
      throw new Error(`include_reasoning asks a language model, and none is chosen on this computer: \`${PRODUCT.command} model\`, or ${PRODUCT.setting('LLM_API_KEY')}`);
    }
    const reasoned = await reasonOverAnalysis(
      {
        root: this.projectPath!,
        facts: run.facts,
        opportunities: carried,
        brief: {
          project: run.facts.name,
          findings: run.findings,
          health: {
            overall: index.overall,
            dimensions: index.dimensions,
            // Both over the size measured now, so the change says what the findings did
            ...(this.analysisCache ? { previous: scoreFindings(this.analysisCache.findings, run.coverage.productLines).overall } : {}),
            size: sizeFactor(run.coverage.productLines),
            ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
          },
          severityWeight: SEVERITY_WEIGHT,
          indexOfWeight: (weight: number) => healthOfWeight(weight, run.coverage.productLines),
        },
        ...(this.analysisCache?.brief ? { previousBrief: this.analysisCache.brief } : {}),
      },
      { requested: includeReasoning ?? false, llm, log: { info: (m) => logger.info(m), warn: (m) => logger.warn(m) } },
    );
    const opportunities = reasoned.opportunities;
    const brief = reasoned.brief;
    const explanations = includeReasoning ? reasoned.record : undefined;

    // Seed the opportunity manager
    this.opportunityManager = new OpportunityManager(opportunities);

    const cache: AnalysisCache = {
      findings: analysisResult.findings,
      opportunities,
      ...(since ? { since } : {}),
      engineVersion: run.engineVersion,
      suppressedByRule,
      ranInFull: ranInFull(run),
      ...(explanations ? { explanations } : {}),
      ...(brief ? { brief } : {}),
      suppressions: {
        applied: run.suppressions.applied.length,
        unused: run.suppressions.unused.map((u) => `${u.loc.file}:${u.loc.line}`),
        invalid: run.suppressions.invalid.map((i) => `${i.loc.file}:${i.loc.line}: ${i.problem}`),
      },
      analyzedAt: nowISO(),
      startedAt: run.startedAt,
      durationMs: Date.now() - start,
      ...(production ? { production } : {}),
      coverage: run.coverage,
      gate: run.gate,
      code: run.code,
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
  /** The input of the one report (`presentation`) of the latest analysis, or null before one. */
  reportInput(): ReportInput | null {
    const cache = this.analysisCache;
    if (!cache || !this.isInitialized()) return null;
    return {
      project: { name: this.getProjectInfo().name, commit: cache.commit ?? null },
      analyzedAt: cache.analyzedAt,
      findings: cache.findings,
      code: cache.code,
      opportunities: this.getOpportunities().list(),
      coverage: cache.coverage,
      gate: cache.gate,
      brief: cache.brief ?? null,
    };
  }

  /** The gate's verdict for the analyzed project as it stands: the one every surface gives. */
  gateVerdict(): GateVerdict {
    const cache = this.getAnalysisCache();
    this.assertInitialized();
    return evaluateGate({ opportunities: this.getOpportunities().list(), coverage: cache!.coverage, inForce: cache!.gate });
  }

  /** What to do now in the analyzed project: the answer every surface gives. */
  inbox(): ProjectInbox {
    const cache = this.getAnalysisCache();
    this.assertInitialized();
    return projectInbox({ opportunities: this.getOpportunities().list(), coverage: cache!.coverage, inForce: cache!.gate, since: cache!.startedAt, kept: cache!.code });
  }

  getAnalysisCache(): AnalysisCache | null {
    return this.analysisCache;
  }

  /**
   * Whether an analysis of the project has completed in this session: what
   * every local tool and resource reads. A project that was opened and whose
   * analysis failed is not one (it would read as analyzed, and empty).
   */
  isInitialized(): boolean {
    return this.isOpen() && this.analysisCache !== null;
  }

  /** Whether a project is open: its graph exists, analyzed yet or not. */
  private isOpen(): boolean {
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
   * The run's opportunities as the analysis before leaves them (its decisions carried over, what was fixed since
   * validated), and what changed since. The analysis before is the record the CLI keeps in the project's directory,
   * which holds the decisions made there (one record of a directory, whoever analyzes it next); without one, this
   * session's own previous analysis; with neither, the run stands as it is.
   */
  private async compareWithBefore(run: Awaited<ReturnType<typeof analyzeProject>>): Promise<{ compared: Opportunity[]; since?: NonNullable<AnalysisCache['since']>; suppressedByRule: Record<string, number> }> {
    const stored = await readStoredAnalysis(await outputDirectoryOf(this.projectPath!));
    const session = this.analysisCache;
    const before = stored
      ? { ...stored, from: 'directory' as const }
      : session
        ? { opportunities: session.opportunities, suppressedByRule: session.suppressedByRule ?? {}, engineVersion: session.engineVersion, ranInFull: session.ranInFull, from: 'session' as const }
        : null;
    const { scope, suppressedByRule } = reconcileScopeOf(run, before?.suppressedByRule, before?.engineVersion, before?.ranInFull);
    if (!before) return { compared: run.opportunities, suppressedByRule };
    const reconciled = reconcileOpportunities(before.opportunities, run.opportunities, run.startedAt, scope);
    return { compared: rankOpportunities(reconciled.opportunities), since: { outcomes: reconciled.outcomes, before: before.from }, suppressedByRule };
  }

  /**
   * Assert that the server has been initialized.
   *
   * @throws {Error} If not initialized.
   */
  private assertInitialized(): void {
    if (!this.isOpen()) {
      throw new Error(
        'Server not initialized. Run the "analyze_here" tool first ' +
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
