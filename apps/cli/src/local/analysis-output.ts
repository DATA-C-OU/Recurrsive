/**
 * @module @recurrsive/cli/local/analysis-output
 *
 * Readers for the files `recurrsive analyze` writes to the output directory
 * (default `.recurrsive/`):
 *
 * - `findings.json`      — `Finding[]`
 * - `opportunities.json` — `OpportunityManager.save()` format
 * - `analysis.json`      — run summary (project, commit, stats, counts…)
 * - `history.jsonl`      — one {@link RunRecord} per analyze run (appended)
 * - `graph.db`           — knowledge graph (SQLite provider)
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import { readFile, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Finding, Opportunity, Severity } from '@recurrsive/core';
import { OpportunityManager } from '@recurrsive/opportunities';
import { createGraphClient, type ExtendedGraphClient } from '@recurrsive/graph';
import type { RecurrsiveConfig } from '@recurrsive/core';

/** Severities from most to least severe. */
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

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
  counts: { findings: number; opportunities: number };
  /** Locations suppressed in the repository, suppressions that matched nothing, and those that cannot apply. */
  suppressions?: {
    applied: Array<{ rule_id: string; file: string; line?: number; reason: string; by: string }>;
    unused: Array<{ rules: string[]; reason: string; at: string }>;
    invalid: Array<{ at: string; text: string; problem: string }>;
  };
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
export function outputDirOf(config: RecurrsiveConfig, projectRoot: string): string {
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
  return runs.sort((a, b) => a.analyzed_at.localeCompare(b.analyzed_at));
}

/**
 * Path of the SQLite graph database, resolved the same way for every command:
 * `graph.connection_string` from the project config when set, otherwise
 * `<output dir>/graph.db`.
 */
export function graphDbPathOf(config: RecurrsiveConfig, outputDir: string): string {
  const configured = (config.graph as Record<string, unknown>)['connection_string'];
  return typeof configured === 'string' && configured ? configured : join(outputDir, 'graph.db');
}

/** Fail clearly unless the project config uses the SQLite graph (the only supported store). */
export function assertSqliteGraph(config: RecurrsiveConfig): void {
  const provider: string = config.graph.provider;
  if (provider !== 'sqlite') {
    throw new Error(
      `Graph provider "${provider}" is not supported: the knowledge graph is stored in SQLite. ` +
      'Set graph.provider to "sqlite" in the project config.',
    );
  }
}

/** Create (or open) the project's SQLite knowledge graph, migrating the schema. */
export function createProjectGraph(config: RecurrsiveConfig, outputDir: string): Promise<ExtendedGraphClient> {
  assertSqliteGraph(config);
  return createGraphClient({ provider: 'sqlite', sqlitePath: graphDbPathOf(config, outputDir) });
}

/**
 * Open the knowledge graph written by `analyze`.
 *
 * @returns The client, or `null` when the database does not exist yet.
 * @throws {Error} When the project config names a provider other than SQLite.
 */
export async function openProjectGraph(config: RecurrsiveConfig, outputDir: string): Promise<ExtendedGraphClient | null> {
  assertSqliteGraph(config);
  if (!existsSync(graphDbPathOf(config, outputDir))) return null;
  return createProjectGraph(config, outputDir);
}
