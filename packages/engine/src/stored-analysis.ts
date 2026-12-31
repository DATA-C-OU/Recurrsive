/**
 * What a project's directory keeps of its latest analysis, for the next one
 * to compare with: the opportunities with the decisions made on them, the
 * locations each rule had suppressed, and the engine that made it. The CLI
 * writes it (`analyze`), with the code its results point at; the CLI and the local MCP tools both
 * read it here, so a decision recorded in a directory is the directory's,
 * whichever of them analyzes it next.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DEFAULT_OUTPUT_DIRECTORY, KeptCodeSchema, type KeptCode, type Opportunity } from '#core';
import { OpportunityManager } from '#opportunities';
import { projectConfigOf } from './project-config.js';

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

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf-8'));
  } catch {
    return null; // not there, or not what this version reads: nothing is kept
  }
}

const CODE_FILE = 'code.json';

/** Keep the code an analysis' results point at in its output directory. */
export async function writeStoredCode(outputDir: string, code: KeptCode): Promise<void> {
  await writeFile(join(outputDir, CODE_FILE), JSON.stringify(code), 'utf-8');
}

/** The code kept with the directory's latest analysis; null when it keeps none, or none this version reads. */
export async function readStoredCode(outputDir: string): Promise<KeptCode | null> {
  const code = KeptCodeSchema.safeParse(await readJson(join(outputDir, CODE_FILE)));
  return code.success ? code.data : null;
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
  const summary = await readJson(join(outputDir, 'analysis.json')) as { suppressions?: { applied?: Array<{ rule_id: string }> }; engine_version?: string; ran_in_full?: unknown } | null;
  const suppressedByRule: Record<string, number> = {};
  for (const applied of summary?.suppressions?.applied ?? []) suppressedByRule[applied.rule_id] = (suppressedByRule[applied.rule_id] ?? 0) + 1;
  const ran = summary?.ran_in_full;
  return {
    opportunities: manager.list(), suppressedByRule, engineVersion: summary?.engine_version,
    ranInFull: Array.isArray(ran) ? ran.filter((rule): rule is string => typeof rule === 'string') : undefined,
  };
}
