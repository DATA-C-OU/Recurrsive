/**
 * @module cli/local/analysis-output
 *
 * What the commands read of a project's folder (`engine`'s project-folder,
 * which says what is in it): the input of the report, the knowledge graph,
 * and what a command says of an analysis another version made.
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PRODUCT, type GateRulesInForce, type ProjectConfig, type Severity } from '#core';
import { createGraphClient, type ExtendedGraphClient } from '#graph';
import { engineVersion, graphFileIn, loadOpportunityManager, readAnalysisSummary, readFindings, readStoredCode, type AnalysisSummaryFile } from '#engine';
import type { ReportInput } from '#presentation';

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

/** Absolute path of the analysis output directory. */
export function outputDirOf(config: ProjectConfig, projectRoot: string): string {
  return resolve(projectRoot, config.output.directory);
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

/** Count findings per severity. */
export function countBySeverity(items: Array<{ severity: Severity }>): Record<Severity, number> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  for (const i of items) counts[i.severity] = (counts[i.severity] ?? 0) + 1;
  return counts;
}

/** Create (or open) the project's knowledge graph, migrating the schema. */
export function createProjectGraph(outputDir: string): Promise<ExtendedGraphClient> {
  return createGraphClient({ provider: 'sqlite', sqlitePath: graphFileIn(outputDir) });
}

/**
 * Open the knowledge graph written by `analyze`.
 *
 * @returns The client, or `null` when the database does not exist yet.
 */
export async function openProjectGraph(outputDir: string): Promise<ExtendedGraphClient | null> {
  return existsSync(graphFileIn(outputDir)) ? createProjectGraph(outputDir) : null;
}
