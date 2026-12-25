/**
 * @module @recurrsive/cli/commands/graph
 *
 * `recurrsive graph`: explore the knowledge graph, or take it away.
 *
 * The parts the project is made of and what they import of each other, which
 * is what it shows when asked for nothing else; statistics, entities of a
 * type, search and what an entity is connected to; and
 * `--export <file>`, the whole graph as one file (JSON, or GraphML for the
 * tools that draw and query graphs): the file the server's download gives.
 *
 * @packageDocumentation
 */

import { mkdir, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import type { Command } from 'commander';
import { plural, type Entity, type EntityType, counted } from '@recurrsive/core';
import { circleWords, CONNECTIONS_SHOWN, graphExportFormatOf, GRAPH_EXPORT_FORMATS, mapWords, type ExtendedGraphClient, type GraphStats } from '@recurrsive/graph';
import { loadConfig } from '../config/loader.js';
import { openProjectGraph, outputDirOf } from '../local/analysis-output.js';
import {
  header,
  error,
  success,
  info,
  bold,
  cyan,
  dim,
  table,
  progressBar,
} from '../output/terminal.js';
import { wholeNumber } from '../options.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Matches `--search` lists: the closest ones, as the graph ranks them. */
const SEARCH_SHOWN = 50;

/** Entities `--neighbors --depth <n>` lists: the nearest ones. */
const NEAREST_SHOWN = 50;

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
  const client = await openProjectGraph(outputDirOf(config, projectRoot));
  return { client, projectRoot };
}

/** The entity a word names, or null after saying why there is none: nothing has that name, or several do. */
async function entityNamed(client: ExtendedGraphClient, word: string): Promise<Entity | null> {
  const { entity, candidates, more } = await client.named(word);
  if (entity) return entity;
  if (candidates.length === 0) {
    error(`Entity not found: ${word}`);
    info('Name it by its path, its name or its ID; find it with --search or --type.');
  } else {
    error(`"${word}" could be any of ${more ? 'more than ' : ''}${plural(candidates.length, 'entity', 'entities')}. Name one by its path or its ID:`);
    console.log(table(['Qualified Name', 'Type', 'ID'], candidates.map((e) => [e.qualified_name, e.type, e.id.slice(0, 8)])));
  }
  process.exitCode = 1;
  return null;
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

/**
 * Register the `graph` command on the Commander program.
 *
 * @param program - The Commander program instance.
 */
export function registerGraphCommand(program: Command): void {
  program
    .command('graph')
    .description('How the project is made: its parts and what they import of each other, and everything the analysis read')
    .option('--map [folder]', 'Show the parts of the project, or of one of its folders, what imports first, and the circles among them (the default)')
    .option('--stats', 'Show entity/relationship counts by type')
    .option('--type <entityType>', 'List entities of a specific type')
    .option('--search <pattern>', 'Find entities whose name, path or description contains the pattern')
    .option('--neighbors <entity>', 'Show what an entity is connected to, a kind at a time (imported by, contains, …): its path, name or ID')
    .option('--depth <n>', 'With --neighbors: the entities within this many steps, nearest first', wholeNumber())
    .option('--limit <n>', `With --neighbors: how many to list (default: ${CONNECTIONS_SHOWN} of each kind, or the nearest ${NEAREST_SHOWN})`, wholeNumber())
    .option('--export <file>', 'Write the whole graph to this file')
    .option('--format <format>', `Format of the exported file: ${GRAPH_EXPORT_FORMATS.join(', ')} (default: by the file's extension, else json)`)
    .action(async (opts: { map?: boolean | string; stats?: boolean; type?: string; search?: string; neighbors?: string; depth?: number; limit?: number; export?: string; format?: string }) => {
      let client: ExtendedGraphClient | null = null;
      try {
        if (opts.format !== undefined && opts.export === undefined) {
          error('--format says how --export <file> is written; name the file to write.');
          process.exitCode = 1;
          return;
        }
        const opened = await getGraphClient();
        client = opened.client;
        if (!client) {
          error('No knowledge graph found. Run `recurrsive analyze` first.');
          process.exitCode = 1;
          return;
        }
        if (opts.export !== undefined) {
          await exportGraph(client, basename(opened.projectRoot), opts.export, opts.format);
          return;
        }
        // Each option is a view of the graph; with none, the map
        if (opts.map || (!opts.stats && !opts.type && !opts.search && !opts.neighbors)) await showMap(client, typeof opts.map === 'string' ? opts.map : undefined);
        if (opts.stats) await showStats(client);
        if (opts.type) await listByType(client, opts.type as EntityType);
        if (opts.search) await searchGraph(client, opts.search);
        if (opts.neighbors) await showNeighbors(client, opts.neighbors, opts.depth ?? 1, opts.limit);
      } catch (err: unknown) {
        error(`Graph error: ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      } finally {
        if (client) await client.dispose();
      }
    });
}

/** The whole graph written to one file, in the format asked for or the one its extension names. */
async function exportGraph(client: ExtendedGraphClient, project: string, file: string, asked: string | undefined): Promise<void> {
  const format = graphExportFormatOf(asked ?? (extname(file).slice(1) || 'json')) ?? (asked === undefined ? 'json' : null);
  if (!format) {
    error(`Invalid format: ${bold(asked ?? '')}. Valid formats: ${GRAPH_EXPORT_FORMATS.map((f) => cyan(f)).join(', ')}`);
    process.exitCode = 1;
    return;
  }
  const { totalEntities, totalRelationships } = await client.getStats();
  const path = resolve(file);
  await mkdir(dirname(path), { recursive: true });
  // Written beside it and put in its place once whole: a file cut short is never taken for the graph
  const part = `${path}.part`;
  await writeFile(part, client.export(project, format), 'utf-8');
  await rename(part, path);
  success(`${plural(totalEntities, 'entity', 'entities')} and ${plural(totalRelationships, 'relationship')} written to ${dim(path)} (${format})`);
}

/** `long…`: a name cut to what a table column holds. */
const cut = (text: string, length: number): string => text.slice(0, length) + (text.length > length ? '…' : '');

/** The parts of the project, or of a folder of it, from the top, and the circles among them. */
async function showMap(client: ExtendedGraphClient, folder: string | undefined): Promise<void> {
  const within = folder?.replace(/^\.?\/+|\/+$/g, '') || null;
  const map = await client.map(within);
  if (map.parts.length === 0) {
    error(within === null
      ? map.unread > 0 ? `No map: the project's ${plural(map.unread, 'source file')} are in languages whose imports are not read.` : 'No map: the analysis found no source files.'
      : `The latest analysis found no source file in ${bold(within)}. Name a folder by its path from the root of the project.`);
    process.exitCode = 1;
    return;
  }
  header(within === null ? 'The parts of the project' : `The parts of ${within}`);
  console.log(dim('  What imports first, what it imports after it; in brackets, how many of its files do.\n'));
  for (const part of mapWords(map)) {
    console.log(`  ${bold(part.path)}  ${dim(part.is)}`);
    if (part.imports) console.log(`    imports ${part.imports}`);
  }
  if (map.circles.length > 0) {
    console.log('');
    for (const circle of map.circles) console.log(`  ${bold(circle.join(', '))} import each other round in a circle.`);
    console.log('  Without these imports there would be none:');
    for (const line of circleWords(map)) console.log(`    ${line}`);
  }
  if (map.unread > 0) console.log(dim(`\n  ${plural(map.unread, 'source file')} in languages whose imports are not read: not on the map.`));
  if (within === null) console.log(dim(`\n  Open one: recurrsive graph --map <folder>`));
  console.log('');
}

/** How many entities and relationships the graph holds, by type. */
async function showStats(client: ExtendedGraphClient): Promise<void> {
  const stats: GraphStats = await client.getStats();
  header('Knowledge Graph Statistics');
  console.log(`  ${bold('Total entities:')}       ${cyan(bold(String(stats.totalEntities)))}`);
  console.log(`  ${bold('Total relationships:')}  ${cyan(bold(String(stats.totalRelationships)))}`);
  console.log('');

  if (Object.keys(stats.entityCountsByType).length > 0) {
    console.log(bold('  Entities by type:'));
    console.log('');
    const entityRows = Object.entries(stats.entityCountsByType)
      .sort((a, b) => b[1] - a[1])
      .map(([type, count]) => [type, String(count), progressBar(count, stats.totalEntities, 15)]);
    console.log(table(['Type', 'Count', 'Distribution'], entityRows));
    console.log('');
  }

  const relationshipTypes = Object.entries(stats.relationshipCountsByType);
  if (relationshipTypes.length > 0) {
    console.log(bold('  Relationships by type:'));
    console.log('');
    const relRows = relationshipTypes.sort((a, b) => b[1] - a[1]).slice(0, 15).map(([type, count]) => [type, String(count)]);
    console.log(table(['Type', 'Count'], relRows));
    if (relRows.length < relationshipTypes.length) console.log(dim(`  ... and ${counted(relationshipTypes.length - relRows.length)} more relationship types`));
    console.log('');
  }
}

/** Entities of a type that a listing shows. */
const TYPE_SHOWN = 50;

/** The entities of one type, the first fifty: what the most depends on first, with how many depend on each. */
async function listByType(client: ExtendedGraphClient, entityType: EntityType): Promise<void> {
  header(`Entities: ${entityType}`);
  const { data: entities, total } = await client.listEntities({ type: entityType, limit: TYPE_SHOWN });
  if (entities.length === 0) {
    info(`No entities of type "${entityType}" found.`);
    return;
  }
  console.log(table(['Name', 'Qualified Name', 'Depend on it', 'ID'], entities.map((e) => [e.name, cut(e.qualified_name, 60), e.dependents > 0 ? counted(e.dependents) : '', e.id.slice(0, 8)])));
  if (total > entities.length) console.log(dim(`\n  The first ${counted(entities.length)} of ${counted(total)}, what the most depends on first.`));
  console.log('');
}

/** The graph's own search, as `recurrsive search` and every other surface. */
async function searchGraph(client: ExtendedGraphClient, pattern: string): Promise<void> {
  header(`Search: "${pattern}"`);
  // One more than is shown, to say when there are more
  const found = await client.searchEntities(pattern, { limit: SEARCH_SHOWN + 1 });
  if (found.length === 0) {
    info(`No entities matching "${pattern}" found.`);
    return;
  }
  const more = found.length > SEARCH_SHOWN;
  console.log(more ? `  The closest ${bold(String(SEARCH_SHOWN))} of more matches:\n` : `  Found ${bold(plural(found.length, 'match', 'matches'))}:\n`);
  console.log(table(['Name', 'Type', 'Qualified Name', 'ID'], found.slice(0, SEARCH_SHOWN).map((m) => [m.name, m.type, cut(m.qualified_name, 50), m.id.slice(0, 8)])));
  if (more) console.log(dim(`\n  More entities match. Narrow the search, or list more: recurrsive search "${pattern}" --limit <n>`));
  console.log('');
}

/** What an entity is connected to, a kind at a time; or, to a greater depth, the entities within reach of it. */
async function showNeighbors(client: ExtendedGraphClient, word: string, depth: number, limit: number | undefined): Promise<void> {
  const entity = await entityNamed(client, word);
  if (!entity) return;
  header(depth === 1 ? `Connections of: ${entity.name}` : `Within ${depth} steps of: ${entity.name}`);
  console.log(`  ${bold('Entity:')}  ${cyan(entity.qualified_name)} (${entity.type})`);
  console.log(`  ${bold('ID:')}      ${dim(entity.id)}`);
  console.log('');
  await (depth === 1 ? showConnections(client, entity, limit ?? CONNECTIONS_SHOWN) : showReach(client, entity, depth, limit ?? NEAREST_SHOWN));
}

/** An entity's own relationships, a kind at a time: how many there are, and the first of them. */
async function showConnections(client: ExtendedGraphClient, entity: Entity, limit: number): Promise<void> {
  const kinds = await client.connections(entity.id, { limit });
  if (kinds.length === 0) info('Nothing in the graph is connected to it.');
  for (const kind of kinds) {
    console.log(`  ${bold(kind.label)} (${counted(kind.total)})\n`);
    console.log(table(['Name', 'Type', 'Qualified Name', 'ID'], kind.connections.map(({ entity: e }) => [e.name, e.type, cut(e.qualified_name, 60), e.id.slice(0, 8)])));
    const more = kind.total - kind.connections.length;
    if (more > 0) console.log(dim(`  ... and ${counted(more)} more (list more with --limit <n>)`));
    console.log('');
  }
}

/** The entities within some steps of one, nearest first, each with the one it was reached from. */
async function showReach(client: ExtendedGraphClient, entity: Entity, depth: number, limit: number): Promise<void> {
  // The entity itself is among those counted
  const { entities, hops, via, truncated } = await client.reach(entity.id, { depth, limit: limit + 1 });
  const nameOf = new Map(entities.map((e) => [e.id, e.name]));
  const others = entities.filter((e) => e.id !== entity.id);
  if (others.length === 0) {
    info('Nothing in the graph is connected to it.');
    return;
  }
  console.log(table(['Steps', 'Name', 'Type', 'Reached from', 'ID'], others.map((e) => [String(hops[e.id]), e.name, e.type, nameOf.get(via[e.id]!) ?? '', e.id.slice(0, 8)])));
  if (truncated) console.log(dim(`\n  The nearest ${others.length}; more are within ${depth} steps (list more with --limit <n>).`));
  console.log('');
}
