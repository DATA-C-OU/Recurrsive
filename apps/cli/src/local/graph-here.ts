/**
 * The knowledge graph of the project a person is in, for the commands that
 * ask it something: opened, or why there is none to open.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT } from '#core';
import type { ExtendedGraphClient } from '#graph';
import { loadConfig } from '../config/loader.js';
import { error } from '../output/terminal.js';
import { openProjectGraph, outputDirOf } from './analysis-output.js';

/** The graph and the root of its project; null once it was said that no analysis was made here, or that the latest one could not keep its graph. */
export async function graphHere(): Promise<{ client: ExtendedGraphClient; projectRoot: string } | null> {
  const { config, projectRoot } = await loadConfig();
  const outputDir = outputDirOf(config, projectRoot);
  const client = await openProjectGraph(outputDir);
  if (client) return { client, projectRoot };
  error(existsSync(join(outputDir, 'analysis.json'))
    ? `The latest analysis here could not keep its knowledge graph. Run \`${PRODUCT.command} analyze\` again: it says why where it cannot.`
    : `No knowledge graph found. Run \`${PRODUCT.command} analyze\` first.`);
  process.exitCode = 1;
  return null;
}
