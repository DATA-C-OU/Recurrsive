/**
 * @module cli/commands/search
 *
 * `search <query>` — Search the knowledge graph.
 *
 * The graph's own search: entities whose name, qualified name or
 * description contains a term of the query, the closest first.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import type { ExtendedGraphClient } from '#graph';
import { loadConfig } from '../config/loader.js';
import { openProjectGraph, outputDirOf } from '../local/analysis-output.js';
import {
  banner,
  header,
  error,
  info,
  bold,
  cyan,
  table,
} from '../output/terminal.js';
import { wholeNumber } from '../options.js';
import { PRODUCT } from '#core';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Create and return a graph client from the current config.
 *
 * @returns The graph client and project root.
 */
async function getGraphClient(): Promise<{
  client: ExtendedGraphClient | null;
  projectRoot: string;
}> {
  const { config, projectRoot } = await loadConfig();
  // Opened with schema migration, so the search index exists and the connection is live.
  const client = await openProjectGraph(outputDirOf(config, projectRoot));

  return { client, projectRoot };
}

/**
 * Truncate a string to a maximum length, appending an ellipsis if needed.
 *
 * @param str - The string to truncate.
 * @param maxLen - Maximum allowed length (default 60).
 * @returns The possibly-truncated string.
 */
function truncate(str: string, maxLen = 60): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen) + '…';
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

/**
 * Register the `search` command on the Commander program.
 *
 * @param program - The Commander program instance.
 */
export function registerSearchCommand(program: Command): void {
  program
    .command('search <query>')
    .description('Search the knowledge graph: entities whose name, path or description contains a term of the query')
    .option('--type <entityType>', 'Filter results by entity type')
    .option('--limit <number>', 'Maximum number of results (default: 20)', wholeNumber())
    .option('--json', 'Output results as JSON')
    .action(
      async (
        query: string,
        opts: {
          type?: string;
          limit?: number;
          json?: boolean;
        },
      ) => {
        let client: ExtendedGraphClient | null = null;

        try {
          const result = await getGraphClient();
          client = result.client;
          if (!client) {
            error(`No knowledge graph found. Run \`${PRODUCT.command} analyze\` first.`);
            process.exitCode = 1;
            return;
          }

          const limit = opts.limit ?? 20;
          const entities = await client.searchEntities(
            query,
            {
              type: opts.type,
              limit,
            },
          );

          // ── JSON output ──────────────────────────────────────
          if (opts.json) {
            console.log(JSON.stringify(entities, null, 2));
            return;
          }

          // ── Table output ─────────────────────────────────────
          banner();
          header(`Search: "${query}"`);

          if (opts.type) {
            info(`Filtered by type: ${bold(opts.type)}`);
          }

          if (entities.length === 0) {
            info(`No results found for "${query}".`);
            console.log('');
            return;
          }

          console.log(
            `  Found ${bold(cyan(String(entities.length)))} result${entities.length !== 1 ? 's' : ''}:\n`,
          );

          const rows = entities.map((e) => [
            e.name,
            e.type,
            truncate(e.qualified_name, 50),
            truncate(e.description ?? '', 40),
          ]);

          console.log(
            table(
              ['Name', 'Type', 'Qualified Name', 'Description'],
              rows,
            ),
          );
          console.log('');
        } catch (err: unknown) {
          error(
            `Search error: ${err instanceof Error ? err.message : String(err)}`,
          );
          process.exitCode = 1;
        } finally {
          if (client) {
            await client.dispose();
          }
        }
      },
    );
}
