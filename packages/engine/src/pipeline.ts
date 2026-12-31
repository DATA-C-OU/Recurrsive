/**
 * The analysis pipeline shared by every surface:
 *
 *   extract facts → build graph → run analyzers → build & rank opportunities
 *
 * Deterministic end to end: the same commit produces the same entity,
 * finding and opportunity IDs. No LLM is involved; explanations can be added
 * on top by the reasoning package, never numbers.
 */

import type {
  Analyzer,
  AnalysisContext,
  AnalysisHistory,
  Entity,
  EntityType,
  Finding,
  GraphClient,
  Opportunity,
  ProjectFacts,
  Relationship,
  RuleFeedback,
  RuleExecutionResult,
} from '#core';
import { addUnder, keepCode, nowISO, plural, type CodePlace, type GateRulesInForce, type KeptCode, appendAll, placesShownWith } from '#core';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { allRules, ANALYZER_DEFINITIONS, codeRead, createDefaultAnalyzers, notAskedFor, partialEvidence, viewsOf } from '#analyzers';
import { readCheckoutLines } from './checkout.js';
import { applySuppressions, type SuppressionResult } from './suppressions.js';
import { coverageOf, type AnalysisCoverage } from './coverage.js';
import { FileFactCache } from './fact-cache.js';
import { decideVulnerabilityLookup, gateRulesOf, projectConfigOf, vulnerabilityChoice } from './project-config.js';
import { describeLookup, lookupVulnerabilities, osvSource, privateModules, privateScopes, whyThere, type AdvisorySource } from './vulnerabilities.js';
import { buildOpportunities, rankOpportunities } from '#opportunities';
import type { ImpactEstimator, ReconcileScope } from '#opportunities';
import { extractFacts } from './facts.js';
import type { ExtractOptions } from './facts.js';
import { factsToGraph } from './graph.js';
import { engineVersion } from './code-version.js';

export type PipelineStage = 'extract' | 'graph' | 'analyze' | 'opportunities';

export interface AnalyzeOptions extends ExtractOptions {
  /**
   * A file to keep each file's facts in between analyses (see `fact-cache.ts`):
   * a file whose content has not changed is not read again. Left out, every
   * file is read.
   */
  factCacheFile?: string;
  analyzers?: Analyzer[];
  /** Only run these analyzer IDs. */
  analyzerIds?: string[];
  estimators?: ImpactEstimator[];
  history?: AnalysisHistory;
  /** Rule IDs to skip (project configuration). */
  disabledRules?: string[];
  /** Per-rule decisions from previous runs, used to calibrate confidence. */
  ruleFeedback?: Record<string, RuleFeedback>;
  /**
   * Known vulnerabilities of what the lockfiles install: a source to ask,
   * `true` for the default one (osv.dev), `false` for none. Left out, the
   * project's own configuration decides (`vulnerabilities.lookup`), and
   * without it nothing is asked: the lookup sends the names and versions of a
   * project's dependencies to a third party.
   */
  vulnerabilities?: AdvisorySource | boolean;
  /**
   * Whether to ask when neither `vulnerabilities` nor the repository's
   * configuration says: the default of the workspace the project is analyzed
   * in (a server's setting). A repository that says `lookup: false` is not
   * asked about whatever this is.
   */
  vulnerabilitiesByDefault?: boolean;
  /** The database to ask when the decision is to ask (default osv.dev, asked from this thread). */
  advisorySource?: AdvisorySource;
  /** The gate rules in force, when the caller has already read them; otherwise the project's own, read from its root. */
  gate?: GateRulesInForce;
  /**
   * Whether the workspace the project is analyzed in keeps the code its
   * results point at (a server's setting; it does unless this says `false`).
   * The project's own configuration (`output.code: false`) can say no as
   * well: either no is enough.
   */
  keepCode?: boolean;
  onStage?: (stage: PipelineStage, detail: string) => void;
}

export interface AnalysisRun {
  facts: ProjectFacts;
  entities: Entity[];
  relationships: Relationship[];
  findings: Finding[];
  /** Ranked, highest priority first. */
  opportunities: Opportunity[];
  analyzers: { run: string[]; failed: Array<{ id: string; error: string }> };
  /**
   * The rules this analysis actually ran. Disabled rules and rules skipped
   * for unavailable required evidence are excluded. An opportunity of any
   * other rule was not checked, so its absence says nothing about whether it was fixed.
   */
  rulesRun: string[];
  /**
   * What each of those rules detects, as it states it now. A later analysis
   * compares with this one, rule by rule, only where this has not changed.
   */
  ruleBasis: Record<string, string>;
  /** The code that made these findings ({@link engineVersion}): whoever keeps the run can tell later whether the same code would make them. */
  engineVersion: string;
  /** What this analysis checked: every number computed from its findings is read with it. */
  coverage: AnalysisCoverage;
  /** The gate rules in force for the project: its own, read from its repository, or the defaults. */
  gate: GateRulesInForce;
  /** What suppressions written in the repository took out, and those that matched nothing or cannot apply. */
  suppressions: Pick<SuppressionResult, 'applied' | 'unused' | 'invalid'>;
  /** The lines of code the results point at, credentials redacted, or who said to keep none. */
  code: KeptCode;
  startedAt: string;
  durationMs: number;
}

/** Read-only GraphClient over an in-memory entity set. */
export class InMemoryGraph implements GraphClient {
  private readonly byId: Map<string, Entity>;
  private readonly out = new Map<string, Relationship[]>();
  private readonly in = new Map<string, Relationship[]>();

  constructor(entities: Entity[], relationships: Relationship[]) {
    this.byId = new Map(entities.map((e) => [e.id, e]));
    for (const r of relationships) {
      addUnder(this.out, r.source_id, r);
      addUnder(this.in, r.target_id, r);
    }
  }

  async getEntity(id: string): Promise<Entity | null> {
    return this.byId.get(id) ?? null;
  }

  async getEntities(type?: EntityType): Promise<Entity[]> {
    return [...this.byId.values()].filter((e) => type === undefined || e.type === type);
  }

  async getRelationships(entityId: string, direction: 'in' | 'out' | 'both' = 'both'): Promise<Relationship[]> {
    return [
      ...(direction !== 'in' ? this.out.get(entityId) ?? [] : []),
      ...(direction !== 'out' ? this.in.get(entityId) ?? [] : []),
    ];
  }

  async query(): Promise<unknown[]> {
    throw new Error('Cypher queries require a graph database backend; the in-memory graph supports entity and relationship lookups only.');
  }

  async getNeighbors(entityId: string, depth = 1): Promise<{ entities: Entity[]; relationships: Relationship[] }> {
    const seen = new Set([entityId]);
    const rels = new Map<string, Relationship>();
    let frontier = [entityId];
    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const r of await this.getRelationships(id)) {
          rels.set(r.id, r);
          const other = r.source_id === id ? r.target_id : r.source_id;
          if (!seen.has(other)) {
            seen.add(other);
            next.push(other);
          }
        }
      }
      frontier = next;
    }
    seen.delete(entityId);
    return { entities: [...seen].map((id) => this.byId.get(id)).filter((e): e is Entity => !!e), relationships: [...rels.values()] };
  }
}

const EMPTY_HISTORY: AnalysisHistory = {
  getPreviousFindings: async () => [],
  getAcceptedOpportunities: async () => [],
  getRejectedOpportunities: async () => [],
};

/** What the project's `.npmrc` files say, for the scopes they send to a registry of their own. Read here and nowhere kept: such a file can hold a token. */
async function npmrcsOf(facts: ProjectFacts): Promise<string[]> {
  const paths = new Set(['.npmrc', ...facts.files.map((f) => f.path).filter((p) => p === '.npmrc' || p.endsWith('/.npmrc'))]);
  const read = await Promise.all([...paths].map((p) => readFile(join(facts.root, p), 'utf8').catch(() => undefined)));
  return read.filter((content): content is string => content !== undefined);
}

/** What a repository says of how it is built, when it has modules of Go: its pipelines, containers, makefiles, scripts and environments. */
async function buildsOf(facts: ProjectFacts): Promise<string[]> {
  if (!facts.lockedPackages.some((p) => p.ecosystem === 'go')) return [];
  const builds = facts.files.filter((f) => f.bytes < 256 * 1024 && (f.role === 'build' || f.role === 'script' || (f.role === 'config' && /\.(ya?ml|env|envrc|toml)$|(^|\/)\.env/.test(f.path)) || /(^|\/)(go\.env|\.envrc|Taskfile)/.test(f.path)));
  return Promise.all(builds.map((f) => readFile(join(facts.root, f.path), 'utf8').catch(() => '')));
}

/** Places of each opportunity whose code is kept before the rest of any other's: as many as a page of one shows. */
const FIRST_PLACES = 20;

/** The code to keep with the results: that of the opportunities ranked first, first; the places past an opportunity's first ones after all of those. */
async function codeOf(facts: ProjectFacts, ranked: readonly Opportunity[], byWorkspace: boolean | undefined): Promise<KeptCode> {
  const places: CodePlace[] = [];
  for (const o of ranked) {
    const first = o.locations.slice(0, FIRST_PLACES);
    appendAll(places, first);
    appendAll(places, placesShownWith(first));
  }
  for (const o of ranked) appendAll(places, o.locations.slice(FIRST_PLACES));
  const here = new Set(facts.files.map((f) => f.path));
  const absent = [...new Set(places.map((p) => p.file))].filter((file) => file !== '.' && !here.has(file)).sort(); // `.` is the project itself
  const off = byWorkspace === false ? 'workspace' : (await projectConfigOf(facts.root))?.output.code === false ? 'repository' : undefined;
  const code = off ? { files: {}, off } as const : await keepCode(places, (file) => readCheckoutLines(facts.root, file));
  return { ...code, ...(absent.length > 0 ? { absent } : {}) };
}

/** A name as it stands inside a sentence: its words small, but for those said letter by letter ("AI systems", "API contracts"). */
const inASentence = (name: string): string => name.split(' ').map((word) => (/^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase())).join(' ');

/** The project's facts, reading again only the files that changed since the cache was kept (when one is given), and saying so. */
async function extractStage(root: string, options: AnalyzeOptions, stage: (stage: PipelineStage, detail: string) => void): Promise<ProjectFacts> {
  // What a stage says is what is happening, in the words of whoever waits for it: every surface shows it as it is
  stage('extract', 'Reading the code');
  const kept = !options.cache && options.factCacheFile ? await FileFactCache.open(options.factCacheFile) : undefined;
  let facts: ProjectFacts;
  try {
    facts = await extractFacts(root, kept ? { ...options, cache: kept } : options);
    kept?.save();
  } finally {
    kept?.close();
  }
  const unchanged = kept && kept.reused > 0 ? ` (${plural(kept.reused, 'file')} unchanged since the last analysis, not read again)` : '';
  const notKept = kept?.notKept ? ` (what was read is not kept, so the next analysis reads every file again: ${kept.notKept})` : '';
  const held = [...(facts.endpoints.length > 0 ? [plural(facts.endpoints.length, 'route')] : []), ...(facts.llmCalls.length > 0 ? [plural(facts.llmCalls.length, 'model call')] : [])];
  stage('extract', `Read ${plural(facts.stats.files, 'file')}${held.length > 0 ? `, with ${held.join(' and ')}` : ''}${unchanged}${notKept}`);
  return facts;
}

/** Analyze the project at `root` end to end. */
export async function analyzeProject(root: string, options: AnalyzeOptions = {}): Promise<AnalysisRun> {
  const started = Date.now();
  const startedAt = nowISO();
  const stage = options.onStage ?? (() => {});

  const facts = await extractStage(root, options, stage);

  // Evidence from outside the repository, only when it is asked for
  const asks = typeof options.vulnerabilities === 'object'
    ? options.vulnerabilities
    : decideVulnerabilityLookup({ chosen: options.vulnerabilities, repository: await vulnerabilityChoice(facts.root), byDefault: options.vulnerabilitiesByDefault });
  const advisories = asks === true ? (options.advisorySource ?? osvSource()) : asks || undefined;
  if (advisories) {
    stage('extract', `Asking ${advisories.name} about ${plural(facts.lockedPackages.length, 'installed package')}`);
    const found = await lookupVulnerabilities(facts.lockedPackages, advisories, { scopes: privateScopes(await npmrcsOf(facts)), modules: privateModules(await buildsOf(facts)) });
    facts.vulnerabilities = { ...found, ...await whyThere(found.advisories, facts.lockedPackages, facts.packages, (path) => readFile(join(facts.root, path), 'utf8')) };
  }

  stage('graph', 'Mapping what depends on what');
  const { entities, relationships } = factsToGraph(facts, startedAt);
  const graph = new InMemoryGraph(entities, relationships);

  const all = options.analyzers ?? createDefaultAnalyzers();
  const analyzers = options.analyzerIds ? all.filter((a) => options.analyzerIds!.includes(a.id)) : all;
  const findings: Finding[] = [];
  const run: string[] = [];
  const failed: AnalysisRun['analyzers']['failed'] = [];
  const ruleExecutions: RuleExecutionResult[] = [];
  const ctx: AnalysisContext = {
    graph,
    facts,
    history: options.history ?? EMPTY_HISTORY,
    config: {
      enabled: true,
      severity_threshold: 'info',
      custom: { disabledRules: options.disabledRules ?? [], ruleFeedback: options.ruleFeedback ?? {} },
    },
    project: {
      name: facts.name,
      root_path: facts.root,
      languages: Object.keys(facts.languages),
      frameworks: facts.frameworks,
      ai_providers: facts.aiProviders,
    },
    emit: () => {},
    recordRuleExecution: (execution) => ruleExecutions.push(execution),
  };
  // recurrsive-ignore performance.sequential-await-in-loop -- the rules are synchronous work on one thread: awaiting the analyzers together would not run them at once, and each stage is reported as it starts
  for (const a of analyzers) {
    stage('analyze', `Checking ${inASentence(a.name)}`);
    try {
      await a.initialize(ctx);
      appendAll(findings, await a.analyze(ctx));
      appendAll(findings, await a.finalize(ctx));
      run.push(a.id);
    } catch (err) {
      failed.push({ id: a.id, error: err instanceof Error ? err.message : String(err) });
    }
  }

  // Locations the team accepted on purpose (ignore comments, the ignore file)
  const suppressed = applySuppressions(findings, facts.suppressions, facts.invalidSuppressions, new Set(allRules().map((r) => r.id)));
  findings.length = 0;
  appendAll(findings, suppressed.findings);

  stage('opportunities', `Turning ${plural(findings.length, 'finding')} into what to do`);
  // Each opportunity keeps what the files it was found in held: the next analysis tells from it whether the code there changed
  const hashOf = new Map(facts.files.map((f) => [f.path, f.hash]));
  const opportunities = rankOpportunities(buildOpportunities(findings, {
    project: facts.name, now: startedAt, ...(options.estimators ? { estimators: options.estimators } : {}),
  })).map((o) => ({ ...o, found_in: foundIn(o.locations, hashOf) }));

  const completed = new Set(run);
  // Keep executions only for analyzers that completed: a partial analyzer failure
  // must not make its earlier rules look like a complete assessment.
  const completedRuleExecutions = ruleExecutions.filter((execution) => completed.has(execution.analyzerId));
  const executionByRule = new Map(completedRuleExecutions.map((execution) => [execution.ruleId, execution]));
  const disabled = new Set(options.disabledRules ?? []);
  const rulesChecked = ANALYZER_DEFINITIONS.filter((d) => completed.has(d.id)).flatMap((d) => d.rules).filter((rule) => {
    const execution = executionByRule.get(rule.id);
    return execution ? execution.status === 'ran' : !disabled.has(rule.id);
  });
  const rulesRun = rulesChecked.map((rule) => rule.id).sort();
  // Evidence that was not asked for is not missing: a rule that reads it is no part of this analysis, and is named beside its count
  const notAsked = allRules().flatMap((rule) => {
    const why = notAskedFor(rule, facts);
    return why ? [{ ruleId: rule.id, needId: why.needId, reason: why.reason }] : [];
  });
  const outside = new Set(notAsked.map((rule) => rule.ruleId));
  const evidenceSkipped = completedRuleExecutions
    .filter((execution) => execution.status === 'skipped' && !outside.has(execution.ruleId))
    .flatMap((execution) => execution.evidence.flatMap((evidence) => (evidence.state === 'unavailable' || evidence.state === 'failed'
      ? [{ ruleId: execution.ruleId, needId: evidence.id, state: evidence.state, reason: evidence.reason ?? 'Required evidence was not available.' }]
      : [])));
  // Ran on evidence that shows what is there but not what is not (a history shorter than its window)
  const evidencePartial = rulesChecked.flatMap((rule) => {
    const partial = partialEvidence(rule, facts);
    return partial ? [{ ruleId: rule.id, needId: partial.needId, reason: partial.reason }] : [];
  });
  // Ran, and could not judge some files: a finding that leaves them was not fixed
  const views = viewsOf(facts);
  const code = codeRead(facts);
  const notAssessed = rulesChecked.flatMap((rule) => {
    const { facts: its, index } = views.of(rule);
    const unjudged = rule.notAssessed?.(its, index);
    return unjudged && unjudged.files.length > 0 ? [{ ruleId: rule.id, files: unjudged.files, reason: unjudged.reason }] : [];
  });
  return {
    facts, entities, relationships, findings, opportunities,
    analyzers: { run, failed },
    rulesRun,
    ruleBasis: Object.fromEntries(rulesChecked.map((r) => [r.id, r.basis])),
    engineVersion: engineVersion(),
    coverage: coverageOf({
      analyzers: { run, failed }, rulesRun, evidenceSkipped, notAsked, evidencePartial, notAssessed,
      // a lookup that did not complete is said as the evidence gap it is
      asked: facts.vulnerabilities && !facts.vulnerabilities.failed ? [describeLookup(facts.vulnerabilities)] : [],
      // How much of the project's source the rules that read code read, and its size: what the health index's points are divided over
      code,
      unreadable: facts.stats.parseErrors,
      productLines: code.lines,
    }),
    gate: options.gate ?? (await gateRulesOf(facts.root)),
    suppressions: { applied: suppressed.applied, unused: suppressed.unused, invalid: suppressed.invalid },
    code: await codeOf(facts, opportunities, options.keepCode),
    startedAt,
    durationMs: Date.now() - started,
  };
}

/**
 * The files of an opportunity's locations, each with the hash of its content now. A file that is not there (the
 * README a rule says is missing is located where it would be) is recorded as holding nothing: writing it is a change.
 */
function foundIn(locations: ReadonlyArray<{ file?: string | undefined }>, hashOf: ReadonlyMap<string, string>): Record<string, string> {
  const files = [...new Set(locations.flatMap((l) => (l.file !== undefined ? [l.file] : [])))].sort();
  return Object.fromEntries(files.map((file) => [file, hashOf.get(file) ?? '']));
}

/** The rules that count commits in a window of the git history: what they reported leaves when the window moves, with no change to the code. */
const LEAVE_WITH_TIME: ReadonlySet<string> = new Set(allRules().filter((rule) => (rule.needs ?? []).some((need) => need.startsWith('git.history'))).map((rule) => rule.id));

/** The rules that read what is outside the repository (the advisories on a package): what they report can grow with no change to the code. */
const READ_OUTSIDE: ReadonlySet<string> = new Set(allRules().filter((rule) => (rule.needs ?? []).some((need) => !need.startsWith('code') && !need.startsWith('git.history'))).map((rule) => rule.id));

/**
 * The rules an analysis ran on all they read, to be kept with it: what one of
 * them finds in the next analysis and did not find in this one, the code
 * added. A rule that ran on less (a history shorter than its window) is left
 * out, since what it did not find was not checked.
 */
export function ranInFull(run: Pick<AnalysisRun, 'rulesRun' | 'coverage'>): string[] {
  const partial = new Set((run.coverage.evidencePartial ?? []).map((p) => p.ruleId));
  return run.rulesRun.filter((rule) => !partial.has(rule));
}

/** Every rule of this version, and for each one that is gone the title of the rule that took its place. */
const RULES: ReadonlySet<string> = new Set(allRules().map((rule) => rule.id));
const REPLACED_BY: ReadonlyMap<string, string> = new Map(allRules().flatMap((rule) => (rule.replaces ?? []).map((id): [string, string] => [id, rule.title])));

/**
 * What a run checked, as the comparison with the analysis before reads it, and
 * the locations it had suppressed by rule (kept for the next comparison): one
 * scope for every surface that keeps outcomes (the CLI, the server).
 */
export function reconcileScopeOf(
  run: Pick<AnalysisRun, 'rulesRun' | 'ruleBasis' | 'coverage' | 'suppressions'> & { facts?: Pick<ProjectFacts, 'files'>; engineVersion?: string },
  suppressedBefore?: Readonly<Record<string, number>>,
  /** The engine that made the analysis before (its `engineVersion`); left out or null when that was not recorded. */
  madeBefore?: string | null,
  /** The rules the analysis before ran on all they read (`ranInFull`); left out or null when there was none, or it was not recorded. */
  ranBefore?: readonly string[] | null,
): { scope: ReconcileScope; suppressedByRule: Record<string, number> } {
  const suppressedByRule = suppressedCounts(run.suppressions.applied);
  return {
    scope: {
      // What each file holds now: with what an opportunity records of the files it was found in, whether its code changed
      ...(run.facts ? { files: new Map(run.facts.files.map((f) => [f.path, { hash: f.hash, ours: f.role !== 'generated' && f.role !== 'vendored' }])) } : {}),
      leaveWithTime: LEAVE_WITH_TIME,
      readOutside: READ_OUTSIDE,
      ...(ranBefore ? { ranBefore: new Set(ranBefore) } : {}),
      // The two analyses compare as a before and an after of the code only when one engine made both
      sameEngine: madeBefore != null && madeBefore === run.engineVersion,
      rulesRun: new Set(run.rulesRun),
      rules: RULES,
      replacedBy: REPLACED_BY,
      partial: new Set((run.coverage.evidencePartial ?? []).map((p) => p.ruleId)),
      notAssessed: new Map((run.coverage.notAssessed ?? []).map((n) => [n.ruleId, new Set(n.files)])),
      ruleBasis: run.ruleBasis,
      suppressed: { ...(suppressedBefore ? { before: suppressedBefore } : {}), after: suppressedByRule },
    },
    suppressedByRule,
  };
}

/** How many locations each rule had suppressed in the repository. */
export function suppressedCounts(applied: ReadonlyArray<{ rule_id: string }>): Record<string, number> {
  const byRule: Record<string, number> = {};
  for (const a of applied) byRule[a.rule_id] = (byRule[a.rule_id] ?? 0) + 1;
  return byRule;
}
