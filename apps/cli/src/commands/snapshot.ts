/**
 * @module @recurrsive/cli/commands/snapshot
 *
 * `recurrsive snapshot export` — Export the knowledge graph to a JSON file.
 * `recurrsive snapshot import <file>` — Import a snapshot JSON file into the graph.
 *
 * Snapshot files contain all entities and relationships from the SQLite
 * graph database, along with metadata (version, project name, timestamps,
 * and aggregate statistics).
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { Command } from 'commander';
import { exportGraphSnapshot, readGraphSnapshot, type ExtendedGraphClient } from '@recurrsive/graph';
import { loadConfig } from '../config/loader.js';
import { createProjectGraph, openProjectGraph, outputDirOf } from '../local/analysis-output.js';
import {
  banner,
  header,
  success,
  error,
  info,
  bold,
  cyan,
  dim,
  table,
} from '../output/terminal.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create and return a graph client from the current config.
 *
 * @returns The graph client, project root, and config.
 */
async function getGraphClient(create: boolean): Promise<{
  client: ExtendedGraphClient;
  projectRoot: string;
  projectName: string;
}> {
  const { config, projectRoot } = await loadConfig();
  const outputDir = outputDirOf(config, projectRoot);
  const client = create
    ? await createProjectGraph(outputDir)
    : await openProjectGraph(outputDir);
  if (!client) {
    throw new Error('No knowledge graph found. Run `recurrsive analyze` first.');
  }

  const projectName = basename(projectRoot);

  return { client, projectRoot, projectName };
}

/** The file an export writes when none is named, like `recurrsive-snapshot-2026-06-30.json`: the name the server's download has. */
function defaultSnapshotFilename(exportedAt: string): string {
  return `recurrsive-snapshot-${exportedAt.slice(0, 10)}.json`;
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

/**
 * Register the `snapshot` command group on the Commander program.
 *
 * Sub-commands:
 * - `snapshot export [--output <path>]`
 * - `snapshot import <file>`
 *
 * @param program - The Commander program instance.
 */
export function registerSnapshotCommand(program: Command): void {
  const snapshotCmd = program
    .command('snapshot')
    .description('Export or import knowledge graph snapshots');

  // ── snapshot export ─────────────────────────────────────────────────────

  snapshotCmd
    .command('export')
    .description('Export the knowledge graph to a JSON snapshot file')
    .option('--output <path>', 'Output file path')
    .action(async (opts: { output?: string }) => {
      let client: ExtendedGraphClient | null = null;

      try {
        const result = await getGraphClient(false);
        client = result.client;

        banner();
        header('Snapshot Export');

        // The one snapshot format (`@recurrsive/graph`): the server and MCP write and read the same file
        info('Reading the knowledge graph...');
        const snapshot = await exportGraphSnapshot(client, result.projectName);
        const { entities, relationships } = snapshot;

        if (entities.length === 0 && relationships.length === 0) {
          error(
            'No data found in the knowledge graph. ' +
              `Run ${bold(cyan('recurrsive analyze'))} first.`,
          );
          process.exitCode = 1;
          return;
        }

        // Determine output path
        const outputPath = resolve(opts.output ?? defaultSnapshotFilename(snapshot.exported_at));
        const dir = resolve(outputPath, '..');
        await mkdir(dir, { recursive: true });

        // Write file
        await writeFile(outputPath, JSON.stringify(snapshot, null, 2), 'utf-8');

        // Display stats
        console.log('');
        console.log(
          `  ${bold('Entities:')}        ${cyan(String(entities.length))}`,
        );
        console.log(
          `  ${bold('Relationships:')}   ${cyan(String(relationships.length))}`,
        );
        console.log('');

        // Entity type breakdown
        const typeRows = Object.entries(snapshot.stats.entity_types).map(([type, count]) => [type, String(count)]);

        if (typeRows.length > 0) {
          console.log(table(['Entity Type', 'Count'], typeRows));
          console.log('');
        }

        success(`Snapshot saved to ${dim(outputPath)}`);
        console.log('');
      } catch (err: unknown) {
        error(
          `Export failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        process.exitCode = 1;
        info(
          `Ensure you have run ${bold(cyan('recurrsive analyze'))} first.`,
        );
      } finally {
        if (client) {
          await client.dispose();
        }
      }
    });

  // ── snapshot import ─────────────────────────────────────────────────────

  snapshotCmd
    .command('import <file>')
    .description('Import a JSON snapshot file into the knowledge graph')
    .action(async (file: string) => {
      let client: ExtendedGraphClient | null = null;

      try {
        const filePath = resolve(file);

        banner();
        header('Snapshot Import');

        // Validate file exists
        if (!existsSync(filePath)) {
          error(`Snapshot file not found: ${dim(filePath)}`);
          process.exitCode = 1;
          return;
        }

        // Read and parse
        info(`Reading snapshot from ${dim(filePath)}...`);
        const raw = await readFile(filePath, 'utf-8');

        let data: unknown;
        try {
          data = JSON.parse(raw);
        } catch {
          error('Invalid JSON: the snapshot file could not be parsed.');
          process.exitCode = 1;
          return;
        }

        // Checked whole before the graph is opened: its lists, their size, every record against the graph's schema
        const read = readGraphSnapshot(data);
        if ('code' in read) {
          error(`Invalid snapshot: ${read.message}`);
          process.exitCode = 1;
          return;
        }

        info(`Snapshot version: ${bold(read.source.source_version)}`);
        info(
          `Contains ${bold(cyan(plural(read.entities.length, 'entity', 'entities')))} and ` +
            `${bold(cyan(plural(read.relationships.length, 'relationship')))}`,
        );
        console.log('');

        // Connect to graph
        const result = await getGraphClient(true);
        client = result.client;

        // One transaction: the whole snapshot is imported, or none of it
        info('Importing entities and relationships...');
        const imported = await client.upsertMany(read.entities, read.relationships);
        const entityCount = imported.entities;
        const relCount = imported.relationships;

        console.log('');
        console.log(
          `  ${bold('Entities imported:')}        ${cyan(String(entityCount))}`,
        );
        console.log(
          `  ${bold('Relationships imported:')}   ${cyan(String(relCount))}`,
        );
        console.log('');

        success('Snapshot imported successfully.');
        console.log('');
      } catch (err: unknown) {
        error(
          `Import failed: ${err instanceof Error ? err.message : String(err)}`,
        );
        process.exitCode = 1;
      } finally {
        if (client) {
          await client.dispose();
        }
      }
    });
}
