/**
 * The folder a project's analyses are kept in, beside its code: written and
 * read here alone, whoever analyzes the project next (a command in a
 * terminal, an agent's tools, the pages open on the same computer). One
 * record of a project, so a decision made on any of them is made on all.
 *
 * - `findings.json`      what the rules found in the latest analysis
 * - `opportunities.json` what is to be done about it, with every decision
 * - `code.json`          the lines of code those point at
 * - `analysis.json`      the latest run: what was read, checked and left out
 * - `history.jsonl`      one {@link RunRecord} a run, the newest last
 * - `graph.db`           the knowledge graph
 *
 * A file is written beside its place and then put there, so that whoever
 * reads it meanwhile finds it whole.
 */

import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  DEFAULT_OUTPUT_DIRECTORY, KeptCodeSchema, PRODUCT, inTextOrder,
  type Finding, type GateRulesInForce, type KeptCode, type Opportunity, type ProjectBrief, type ProjectFacts, type ReasoningRecord, type Severity,
} from '#core';
import { OpportunityManager, isClosed, type Outcome } from '#opportunities';
import type { AnalysisCoverage } from './coverage.js';
import { scoreFindings } from './health.js';
import { ranInFull, suppressedCounts, type AnalysisRun } from './pipeline.js';
import { projectConfigOf } from './project-config.js';
import type { SuppressedLocation } from './suppressions.js';

const FILES = { findings: 'findings.json', opportunities: 'opportunities.json', code: 'code.json', summary: 'analysis.json', history: 'history.jsonl', graph: 'graph.db' } as const;

/** What was read of a deployment's metrics for a run, never with the token that read them. */
export interface ProductionNote {
  ok: boolean;
  read_at: string;
  source: string;
  error?: string;
  series_count: number;
  alerts_firing: string[];
  ai_spend_usd_24h?: number;
}

/** What suppressions written in the repository took out, those that matched nothing, and those that cannot apply. */
export interface SuppressionsSaid {
  applied: SuppressedLocation[];
  unused: Array<{ rules: string[]; reason: string; at: string }>;
  invalid: Array<{ at: string; text: string; problem: string }>;
}

/** Contents of `analysis.json`. What was not recorded from the start is absent in one written before it was. */
export interface AnalysisSummaryFile {
  /** The run it is of: its line of the history has the same. */
  run_id?: string;
  project: string;
  commit?: string | null;
  analyzed_at: string;
  duration_ms: number;
  stats: ProjectFacts['stats'];
  languages: Record<string, number>;
  frameworks: string[];
  ai_providers: string[];
  graph: { entities: number; relationships: number };
  analyzers: { run: string[]; failed: Array<{ id: string; error: string }> };
  /** The code that made the findings (the engine's `engineVersion`). */
  engine_version?: string;
  /** The rules it ran on all they read: what one of them finds next and did not find here, the code added. */
  ran_in_full?: string[];
  /** What the analysis checked. Read through `storedCoverage`: a summary written before it was recorded has none. */
  coverage?: AnalysisCoverage;
  /** The gate's rules in force for the project at this analysis. */
  gate?: GateRulesInForce;
  counts: { findings: number; opportunities: number };
  suppressions?: SuppressionsSaid;
  /** What the model's reading did in this run, when it was asked for. */
  explanations?: ReasoningRecord;
  /** The model's brief of the analysis, kept while it still describes it. */
  brief?: ProjectBrief;
  production?: ProductionNote;
}

/** One line of `history.jsonl`. What was not recorded from the start is absent on a line written before it was. */
export interface RunRecord {
  run_id?: string;
  analyzed_at: string;
  project: string;
  commit: string | null;
  duration_ms: number;
  files: number;
  findings: number;
  /** Open opportunities after the run. */
  opportunities: number;
  by_severity: Record<Severity, number>;
  /** Findings per rule id (from `finding.metadata.rule_id`). */
  by_rule: Record<string, number>;
  /** The health index of the run, and the findings of each of its dimensions. */
  health?: number;
  by_dimension?: Record<string, number>;
  /** Locations taken out by suppressions written in the repository. */
  suppressed?: number;
  engine_version?: string;
  coverage?: AnalysisCoverage;
  explanations?: ReasoningRecord;
  production?: ProductionNote;
  /** What it verified of the opportunities before it: fixes, regressions, what is no longer detected. */
  outcomes?: Outcome[];
}

export interface StoredAnalysis {
  /** The opportunities as they were kept, each with its status and the reason of its decision. */
  opportunities: Opportunity[];
  /** How many locations each rule had suppressed in the repository. */
  suppressedByRule: Record<string, number>;
  /** The engine that made it (its `engineVersion`); undefined when it was kept before that was recorded. */
  engineVersion: string | undefined;
  /** The rules it ran on all they read; undefined when it was kept before that was recorded. */
  ranInFull: string[] | undefined;
}

/**
 * The directory an analysis of the project at `root` keeps its results in:
 * what its configuration says (`output.directory`), the folder when it
 * says nothing, has no configuration, or has one that cannot be read.
 */
export async function outputDirectoryOf(root: string): Promise<string> {
  return resolve(root, (await projectConfigOf(root))?.output.directory ?? DEFAULT_OUTPUT_DIRECTORY);
}

/** The knowledge graph of the project whose results are kept in a directory. */
export const graphFileIn = (outputDir: string): string => join(outputDir, FILES.graph);

// ── Reading ──────────────────────────────────────────────────────────────────

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null; // not there, or not what this version reads: nothing is kept
  }
}

/** What the rules found in the latest analysis; null when there is none to read. */
export async function readFindings(outputDir: string): Promise<Finding[] | null> {
  const data = await readJson(join(outputDir, FILES.findings));
  return Array.isArray(data) ? (data as Finding[]) : null;
}

/** The latest run; null when there is none to read. */
export async function readAnalysisSummary(outputDir: string): Promise<AnalysisSummaryFile | null> {
  return (await readJson(join(outputDir, FILES.summary))) as AnalysisSummaryFile | null;
}

/** The code kept with the directory's latest analysis; null when it keeps none, or none this version reads. */
export async function readStoredCode(outputDir: string): Promise<KeptCode | null> {
  const code = KeptCodeSchema.safeParse(await readJson(join(outputDir, FILES.code)));
  return code.success ? code.data : null;
}

/** The opportunities with the decisions made on them; null when there are none to read. */
export async function loadOpportunityManager(outputDir: string): Promise<OpportunityManager | null> {
  const opportunities = await readJson(join(outputDir, FILES.opportunities));
  if (!Array.isArray(opportunities)) return null;
  const manager = new OpportunityManager();
  manager.import(opportunities);
  return manager;
}

/** What the directory keeps of the analysis before; null when it keeps none (a first analysis, or files this version cannot read). */
export async function readStoredAnalysis(outputDir: string): Promise<StoredAnalysis | null> {
  const manager = await loadOpportunityManager(outputDir);
  if (!manager) return null;
  const summary = await readAnalysisSummary(outputDir);
  return {
    opportunities: manager.list(), suppressedByRule: suppressedCounts(summary?.suppressions?.applied ?? []), engineVersion: summary?.engine_version,
    ranInFull: Array.isArray(summary?.ran_in_full) ? summary.ran_in_full.filter((rule) => typeof rule === 'string') : undefined,
  };
}

/** The runs of the history, oldest first; a line that cannot be read is passed over. */
export async function readRunHistory(outputDir: string): Promise<RunRecord[]> {
  const text = await readFile(join(outputDir, FILES.history), 'utf-8').catch(() => '');
  const runs = text.split('\n').flatMap((line): RunRecord[] => {
    try {
      return line.trim() ? [JSON.parse(line) as RunRecord] : [];
    } catch {
      return [];
    }
  });
  return runs.sort((a, b) => inTextOrder(a.analyzed_at, b.analyzed_at));
}

/**
 * Which results a directory holds, as far as its files say without being
 * read: another stamp, and somebody analyzed the project or decided
 * something since. Null when it keeps none.
 */
export async function stampOf(outputDir: string): Promise<string | null> {
  try {
    const files = await Promise.all([FILES.summary, FILES.opportunities].map((name) => stat(join(outputDir, name))));
    return files.map(({ mtimeMs, size }) => `${mtimeMs}:${size}`).join(' ');
  } catch {
    return null;
  }
}

// ── Writing ──────────────────────────────────────────────────────────────────

async function put(path: string, text: string): Promise<void> {
  const beside = `${path}.${process.pid}`;
  await writeFile(beside, text, 'utf-8');
  await rename(beside, path);
}

/**
 * Keeps what an analysis writes in a project's folder out of its git
 * history, and the configuration in it: results, reports, the graph and the
 * run history are this machine's; `config.json` is the project's (the gate's
 * rules among it) and is committed with the code. Written the first time
 * anything is written there, so `git add` after a first analysis commits no
 * database. Returns the file's path when it was written; nothing when one is
 * there, or the results go to another directory.
 */
export async function keepResultsOutOfGit(outputDir: string): Promise<string | undefined> {
  const path = join(outputDir, '.gitignore');
  if (basename(outputDir) !== PRODUCT.folder) return undefined;
  await mkdir(outputDir, { recursive: true });
  // What is there stays as it is: written only where there is none, in one step
  const ours = await writeFile(path, [
    `# ${PRODUCT.name} writes its results here; the configuration is the project's and is committed`,
    '*',
    '!.gitignore',
    '!config.json',
    '!config.yaml',
    '!config.yml',
    '',
  ].join('\n'), { encoding: 'utf-8', flag: 'wx' }).then(() => true, (err: NodeJS.ErrnoException) => { if (err.code === 'EEXIST') return false; throw err; });
  return ours ? path : undefined;
}

/** Keep the opportunities as they are now, with every decision made on them. */
export function keepOpportunities(outputDir: string, opportunities: readonly Opportunity[]): Promise<void> {
  return put(join(outputDir, FILES.opportunities), JSON.stringify(opportunities, null, 2));
}

/** Keep this code with the directory's results, in place of what was: of one that may keep none, who said so. */
export function keepCodeIn(outputDir: string, code: KeptCode): Promise<void> {
  return put(join(outputDir, FILES.code), JSON.stringify(code));
}

/** A run as whoever made it has it when it is over. */
export interface FinishedRun {
  id: string;
  run: Pick<AnalysisRun, 'findings' | 'analyzers' | 'rulesRun' | 'engineVersion' | 'coverage' | 'gate' | 'suppressions' | 'code' | 'startedAt' | 'durationMs'>
    & { facts: Pick<ProjectFacts, 'name' | 'commit' | 'stats' | 'languages' | 'frameworks' | 'aiProviders'> };
  graph: { entities: number; relationships: number };
  /** All of them, each as the decisions made on it left it. */
  opportunities: readonly Opportunity[];
  /** What changed since the run before. */
  outcomes: readonly Outcome[];
  /** What the model's reading did, when it was asked for. */
  explanations?: ReasoningRecord;
  brief?: ProjectBrief;
  production?: ProductionNote;
}

/** What suppressions did in a run, each with where it is written. */
export const suppressionsSaid = ({ applied, unused, invalid }: AnalysisRun['suppressions']): SuppressionsSaid => ({
  applied,
  unused: unused.map((u) => ({ rules: u.rules, reason: u.reason, at: `${u.loc.file}:${u.loc.line}` })),
  invalid: invalid.map((i) => ({ at: `${i.loc.file}:${i.loc.line}`, text: i.text, problem: i.problem })),
});

const openOf = (opportunities: readonly Opportunity[]): number => opportunities.filter((o) => !isClosed(o)).length;

/** What `analysis.json` says of a run. */
export function summaryOf({ id, run, graph, opportunities, explanations, brief, production }: FinishedRun): AnalysisSummaryFile {
  const { facts, findings } = run;
  return {
    run_id: id,
    engine_version: run.engineVersion,
    ran_in_full: ranInFull(run),
    project: facts.name,
    commit: facts.commit,
    analyzed_at: run.startedAt,
    duration_ms: run.durationMs,
    stats: facts.stats,
    languages: facts.languages,
    frameworks: facts.frameworks,
    ai_providers: facts.aiProviders,
    graph,
    analyzers: run.analyzers,
    coverage: run.coverage,
    gate: run.gate,
    counts: { findings: findings.length, opportunities: openOf(opportunities) },
    ...(explanations ? { explanations } : {}),
    ...(brief ? { brief } : {}),
    suppressions: suppressionsSaid(run.suppressions),
    ...(production ? { production } : {}),
  };
}

/** The line of the history that says what a run found. */
export function runRecordOf(summary: AnalysisSummaryFile, findings: readonly Finding[], outcomes?: readonly Outcome[]): RunRecord {
  const byRule: Record<string, number> = {};
  const bySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const finding of findings) {
    const named = finding.metadata?.['rule_id'];
    const rule = typeof named === 'string' ? named : finding.analyzer_id;
    byRule[rule] = (byRule[rule] ?? 0) + 1;
    bySeverity[finding.severity]++;
  }
  const { overall, counts } = scoreFindings(findings, summary.coverage?.productLines);
  return {
    ...(summary.run_id ? { run_id: summary.run_id } : {}),
    analyzed_at: summary.analyzed_at,
    project: summary.project,
    commit: summary.commit ?? null,
    duration_ms: summary.duration_ms,
    files: summary.stats.files,
    findings: findings.length,
    opportunities: summary.counts.opportunities,
    by_severity: bySeverity,
    by_rule: byRule,
    health: overall,
    by_dimension: counts,
    suppressed: summary.suppressions?.applied.length ?? 0,
    ...(summary.engine_version ? { engine_version: summary.engine_version } : {}),
    ...(summary.coverage ? { coverage: summary.coverage } : {}),
    ...(summary.explanations ? { explanations: summary.explanations } : {}),
    ...(summary.production ? { production: summary.production } : {}),
    // What is new is the run's own findings: the others say what became of the ones before
    ...(outcomes ? { outcomes: outcomes.filter((o) => o.kind !== 'new') } : {}),
  };
}

/** Keep a run's results, in place of those of the run before it, and its line of the history. */
export async function keepRun(outputDir: string, finished: FinishedRun): Promise<void> {
  const summary = summaryOf(finished);
  await mkdir(outputDir, { recursive: true });
  await keepResultsOutOfGit(outputDir);
  await put(join(outputDir, FILES.findings), JSON.stringify(finished.run.findings, null, 2));
  await keepCodeIn(outputDir, finished.run.code);
  await appendFile(join(outputDir, FILES.history), `${JSON.stringify(runRecordOf(summary, finished.run.findings, finished.outcomes))}\n`, 'utf-8');
  await keepOpportunities(outputDir, finished.opportunities);
  // Last: whoever sees another summary finds everything it speaks of
  await put(join(outputDir, FILES.summary), JSON.stringify(summary, null, 2));
}
