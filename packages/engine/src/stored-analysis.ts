/**
 * What a project's directory keeps of its latest analysis, for the next one
 * to compare with: the opportunities with the decisions made on them, the
 * locations each rule had suppressed, and the engine that made it. The CLI
 * writes it (`recurrsive analyze`); the CLI and the local MCP tools both
 * read it here, so a decision recorded in a directory is the directory's,
 * whichever of them analyzes it next.
 */

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { RecurrsiveConfigSchema, type Opportunity } from '@recurrsive/core';
import { OpportunityManager } from '@recurrsive/opportunities';
import { projectConfigFileAt, readProjectConfigData } from './project-config.js';

export interface StoredAnalysis {
  /** The opportunities as they were kept, each with its status and the reason of its decision. */
  opportunities: Opportunity[];
  /** How many locations each rule had suppressed in the repository. */
  suppressedByRule: Record<string, number>;
  /** The engine that made it (its `engineVersion`); undefined when it was kept before that was recorded. */
  engineVersion: string | undefined;
}

/**
 * The directory an analysis of the project at `root` keeps its results in:
 * what its configuration says (`output.directory`), `.recurrsive` when it
 * says nothing, has no configuration, or has one that cannot be read.
 */
export async function outputDirectoryOf(root: string): Promise<string> {
  const file = projectConfigFileAt(root);
  if (file) {
    try {
      const config = RecurrsiveConfigSchema.safeParse(await readProjectConfigData(join(root, file)));
      if (config.success) return resolve(root, config.data.output.directory);
    } catch {
      // the gate says what is wrong with the file; the results are where they are by default
    }
  }
  return resolve(root, '.recurrsive');
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null; // not there, or not what this version reads: nothing is kept
  }
}

/** What the directory keeps of the analysis before; null when it keeps none (a first analysis, or files this version cannot read). */
export async function readStoredAnalysis(outputDir: string): Promise<StoredAnalysis | null> {
  const opportunities = await readJson(join(outputDir, 'opportunities.json'));
  if (!Array.isArray(opportunities)) return null;
  const manager = new OpportunityManager();
  try {
    manager.import(opportunities);
  } catch {
    return null;
  }
  const summary = await readJson(join(outputDir, 'analysis.json')) as { suppressions?: { applied?: Array<{ rule_id: string }> }; engine_version?: string } | null;
  const suppressedByRule: Record<string, number> = {};
  for (const applied of summary?.suppressions?.applied ?? []) suppressedByRule[applied.rule_id] = (suppressedByRule[applied.rule_id] ?? 0) + 1;
  return { opportunities: manager.list(), suppressedByRule, engineVersion: summary?.engine_version };
}
