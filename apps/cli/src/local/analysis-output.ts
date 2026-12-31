/**
 * @module cli/local/analysis-output
 *
 * Readers for the files `analyze` writes to the output directory
 * (default the project's folder):
 *
 * - `findings.json`      — `Finding[]`
 * - `opportunities.json` — `OpportunityManager.save()` format
 * - `code.json`          — the lines of code they point at (`KeptCode`)
 * - `analysis.json`      — run summary (project, commit, stats, counts…)
 * - `history.jsonl`      — one {@link RunRecord} per analyze run (appended)
 * - `graph.db`           — knowledge graph (SQLite)
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import { readFile, appendFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { Finding, GateRulesInForce, Opportunity, ProjectBrief, Severity } from '#core';
import type { ReasoningRecord } from '#reasoning';
import { OpportunityManager } from '#opportunities';
import { createGraphClient, type ExtendedGraphClient } from '#graph';
import type { ProjectConfig } from '#core';
import { engineVersion, readStoredCode, type AnalysisCoverage } from '#engine';
import type { ReportInput } from '#presentation';
import { PRODUCT, inTextOrder } from '#core';

/**
 * Keeps what an analysis writes in a project's the project's folder out of its git
 * history, and the configuration in it: results, reports, the graph and the
 * run history are this machine's; `config.json` is the project's (the gate's
 * rules among it) and is committed with the code. Written the first time
 * anything is written there, by `init` or by an analysis, so `git add` after
 * a first analysis commits no database. Returns the file's path when it was
 * written; nothing when one is there, or the results go to another directory.
 */
export async function keepResultsOutOfGit(outputDir: string): Promise<string | undefined> {
  const path = join(outputDir, '.gitignore');
  if (basename(outputDir) !== PRODUCT.folder || existsSync(path)) return undefined;
  await writeFile(path, [
    `# ${PRODUCT.name} writes its results here; the configuration is the project's and is committed`,
    '*',
    '!.gitignore',
    '!config.json',
    '!config.yaml',
    '!config.yml',
    '',
  ].join('\n'), 'utf-8');
  return path;
}

/** Severities from most to least severe. */
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

/** What a saved analysis made by another version of the engine than the installed one says before it is shown. */
export const OTHER_ENGINE_NOTE = `This analysis was made by a different version of ${PRODUCT.name}: what follows is what that version found. Run \`${PRODUCT.command} analyze\` to see what this one finds.`;

/**
 * Whether a saved analysis was made by another version of the engine: its
 * findings come from other code than the installed one, so a finding a rule
 * no longer makes is still listed. One written before analyses recorded it was.
 */
export function madeByAnotherEngine(summary: Pick<AnalysisSummaryFile, 'engine_version'>): boolean {
  return summary.engine_version !== engineVersion();
}

/** Contents of `analysis.json`. */
export interface AnalysisSummaryFile {
  project: string;
  commit?: string | null;
  analyzed_at: string;
  duration_ms: number;
  stats: {
    files: number;
    sourceFiles: number;
    testFiles: number;
    sourceLines?: number;
    parseErrors: Array<{ file: string; error: string }>;
  };
  languages: Record<string, number>;
  frameworks: string[];
  ai_providers: string[];
  graph: { entities: number; relationships: number };
  analyzers: { run: string[]; failed: Array<{ id: string; error: string }> };
  /** The code that made the findings (the engine's `engineVersion`); absent in a summary written before it was recorded. */
  engine_version?: string;
  /** The rules it ran on all they read: what one of them finds next and did not find here, the code added. Absent in a summary written before it was recorded. */
  ran_in_full?: string[];
  /** What the analysis checked. Read through `storedCoverage`: a summary written before it was recorded has none. */
  coverage?: AnalysisCoverage;
  counts: { findings: number; opportunities: number };
  /** Locations suppressed in the repository, suppressions that matched nothing, and those that cannot apply. */
  suppressions?: {
    applied: Array<{ rule_id: string; file: string; line?: number; reason: string; by: string }>;
    unused: Array<{ rules: string[]; reason: string; at: string }>;
    invalid: Array<{ at: string; text: string; problem: string }>;
  };
  /** What the model's reading did in this run, when it was asked for (`--explain`). */
  explanations?: ReasoningRecord;
  /** The model's brief of the analysis, kept while it still describes it. */
  brief?: ProjectBrief;
  /** The production metrics read for this run (`--metrics-url`), never the token. */
  production?: {
    ok: boolean;
    read_at: string;
    source: string;
    error?: string;
    series_count: number;
    alerts_firing: string[];
    ai_spend_usd_24h?: number;
  };
}

/** One line of `history.jsonl`. */
export interface RunRecord {
  analyzed_at: string;
  project: string;
  commit: string | null;
  duration_ms: number;
  files: number;
  findings: number;
  opportunities: number;
  by_severity: Record<Severity, number>;
  /** Findings per rule id (from `finding.metadata.rule_id`). */
  by_rule: Record<string, number>;
}

/** Absolute path of the analysis output directory. */
export function outputDirOf(config: ProjectConfig, projectRoot: string): string {
  return resolve(projectRoot, config.output.directory);
}

async function readJson<T>(path: string): Promise<T | null> {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(await readFile(path, 'utf-8')) as T;
  } catch {
    return null;
  }
}

/** Read `findings.json`; `null` when it does not exist or cannot be parsed. */
export async function readFindings(outputDir: string): Promise<Finding[] | null> {
  const data = await readJson<unknown>(join(outputDir, 'findings.json'));
  return Array.isArray(data) ? (data as Finding[]) : null;
}

/** Read `analysis.json`; `null` when missing. */
export function readAnalysisSummary(outputDir: string): Promise<AnalysisSummaryFile | null> {
  return readJson<AnalysisSummaryFile>(join(outputDir, 'analysis.json'));
}

/**
 * The input of the one report (`presentation`) from what
 * `analyze` wrote: the summary, the findings and the
 * opportunities with their decisions, judged by the gate rules in force now.
 * Null when there is no analysis output.
 */
export async function readReportInput(outputDir: string, gate: GateRulesInForce, title?: string): Promise<ReportInput | null> {
  const summary = await readAnalysisSummary(outputDir);
  const findings = await readFindings(outputDir);
  const manager = await loadOpportunityManager(outputDir);
  if (!summary || !findings || !manager) return null;
  return {
    project: { name: summary.project, commit: summary.commit ?? null },
    analyzedAt: summary.analyzed_at,
    findings,
    code: await readStoredCode(outputDir),
    opportunities: manager.list(),
    coverage: summary.coverage ?? null,
    gate,
    ...(summary.brief ? { brief: summary.brief } : {}),
    ...(title ? { title } : {}),
  };
}

/** Load `opportunities.json` into an {@link OpportunityManager}; `null` when missing or invalid. */
export async function loadOpportunityManager(outputDir: string): Promise<OpportunityManager | null> {
  const path = join(outputDir, 'opportunities.json');
  if (!existsSync(path)) return null;
  const manager = new OpportunityManager();
  try {
    await manager.load(path);
    return manager;
  } catch {
    return null;
  }
}

/** Count findings per severity. */
export function countBySeverity(items: Array<{ severity: Severity }>): Record<Severity, number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  for (const i of items) counts[i.severity] = (counts[i.severity] ?? 0) + 1;
  return counts;
}

/** Build the history record of a run from what `analyze` wrote. */
export function buildRunRecord(summary: AnalysisSummaryFile, findings: Finding[], opportunities: Opportunity[]): RunRecord {
  const byRule: Record<string, number> = {};
  for (const f of findings) {
    const rule = typeof f.metadata?.['rule_id'] === 'string' ? (f.metadata['rule_id'] as string) : f.analyzer_id;
    byRule[rule] = (byRule[rule] ?? 0) + 1;
  }
  return {
    analyzed_at: summary.analyzed_at,
    project: summary.project,
    commit: summary.commit ?? null,
    duration_ms: summary.duration_ms,
    files: summary.stats.files,
    findings: findings.length,
    opportunities: opportunities.length,
    by_severity: countBySeverity(findings),
    by_rule: byRule,
  };
}

/** Append a run to `history.jsonl`. */
export async function appendRunHistory(outputDir: string, record: RunRecord): Promise<void> {
  await appendFile(join(outputDir, 'history.jsonl'), `${JSON.stringify(record)}\n`, 'utf-8');
}

/** Read `history.jsonl` (oldest first); malformed lines are skipped. */
export async function readRunHistory(outputDir: string): Promise<RunRecord[]> {
  const path = join(outputDir, 'history.jsonl');
  if (!existsSync(path)) return [];
  const runs: RunRecord[] = [];
  for (const line of (await readFile(path, 'utf-8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      runs.push(JSON.parse(line) as RunRecord);
    } catch {
      // skip malformed line
    }
  }
  return runs.sort((a, b) => inTextOrder(a.analyzed_at, b.analyzed_at));
}

/** The project's knowledge graph: `graph.db` in the output directory. */
export function graphDbPathOf(outputDir: string): string {
  return join(outputDir, 'graph.db');
}

/** Create (or open) the project's SQLite knowledge graph, migrating the schema. */
export function createProjectGraph(outputDir: string): Promise<ExtendedGraphClient> {
  return createGraphClient({ provider: 'sqlite', sqlitePath: graphDbPathOf(outputDir) });
}

/**
 * Open the knowledge graph written by `analyze`.
 *
 * @returns The client, or `null` when the database does not exist yet.
 */
export async function openProjectGraph(outputDir: string): Promise<ExtendedGraphClient | null> {
  if (!existsSync(graphDbPathOf(outputDir))) return null;
  return createProjectGraph(outputDir);
}
