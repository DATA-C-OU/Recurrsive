/**
 * `recurrsive snapshot export` and `snapshot import` on real graphs: each
 * test has its own directory with a SQLite graph written through the graph
 * client, and runs the real command. (`local-commands.test.ts` round-trips
 * the graph of a real analysis.)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { VERSION, type Entity, type EntityType, type Relationship } from '@recurrsive/core';
import { createGraphClient, type GraphSnapshot } from '@recurrsive/graph';
import { runCli } from '../helpers/run-cli.js';

const at = '2026-12-01T00:00:00.000Z';

function entity(name: string, type: EntityType): Entity {
  return {
    id: crypto.randomUUID(), type, name, qualified_name: `src/services.ts:${name}`, source: 'test',
    properties: { exported: true }, tags: ['fixture'], created_at: at, updated_at: at, last_seen_at: at,
  };
}

const service = entity('UserService', 'class');
const login = entity('login', 'function');
const logout = entity('logout', 'function');
const calls: Relationship = {
  id: crypto.randomUUID(), type: 'calls', source_id: login.id, target_id: service.id,
  properties: {}, confidence: 1, source: 'test', created_at: at, updated_at: at,
};

let root = '';
/** A project directory whose graph holds the three entities and the call. */
let project = '';

const graphAt = (dir: string) => createGraphClient({ provider: 'sqlite', sqlitePath: join(dir, '.recurrsive', 'graph.db') });

async function emptyProject(name: string): Promise<string> {
  const dir = join(root, name);
  await mkdir(join(dir, '.recurrsive'), { recursive: true });
  return dir;
}

async function statsOf(dir: string): Promise<{ entities: number; relationships: number }> {
  const graph = await graphAt(dir);
  try {
    const stats = await graph.getStats();
    return { entities: stats.totalEntities, relationships: stats.totalRelationships };
  } finally {
    await graph.dispose();
  }
}

const readSnapshot = async (file: string): Promise<GraphSnapshot> => JSON.parse(await readFile(file, 'utf8')) as GraphSnapshot;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-cli-snapshot-'));
  project = await emptyProject('shop');
  const graph = await graphAt(project);
  await graph.upsertMany([service, login, logout], [calls]);
  await graph.dispose();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('recurrsive snapshot export', () => {
  it('writes the whole graph in the one snapshot format, and says what it wrote', async () => {
    const file = join(root, 'out', 'shop.json');
    const { output, exitCode } = await runCli(project, 'snapshot', 'export', '--output', file);
    expect(exitCode, output).toBe(0);
    const snapshot = await readSnapshot(file);
    expect(snapshot).toMatchObject({ version: VERSION, project: basename(project) });
    expect(snapshot.entities).toEqual(expect.arrayContaining([service, login, logout])); // properties and tags as objects, not JSON text
    expect(snapshot.entities).toHaveLength(3);
    expect(snapshot.relationships).toEqual([calls]);
    expect(snapshot.stats).toEqual({ entity_count: 3, relationship_count: 1, entity_types: { function: 2, class: 1 }, relationship_types: { calls: 1 } });
    expect(output).toMatch(/Entities:\s+3/);
    expect(output).toMatch(/Relationships:\s+1/);
    expect(output).toMatch(/function\s+│?\s*2/);
    expect(output).toContain(`Snapshot saved to ${file}`);
  });

  it('names the file after the day when no --output is given', async () => {
    const { exitCode } = await runCli(project, 'snapshot', 'export');
    expect(exitCode).toBe(0);
    const written = (await readdir(project)).filter((f) => f.endsWith('.json'));
    expect(written).toHaveLength(1);
    expect(written[0]).toMatch(/^recurrsive-snapshot-\d{4}-\d{2}-\d{2}\.json$/);
    expect(written[0]).toBe(`recurrsive-snapshot-${(await readSnapshot(join(project, written[0]!))).exported_at.slice(0, 10)}.json`);
  });

  it('fails, writing nothing, when there is no graph or the graph is empty', async () => {
    const none = join(root, 'never-analyzed');
    await mkdir(none);
    const missing = await runCli(none, 'snapshot', 'export', '--output', join(root, 'none.json'));
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain('No knowledge graph found. Run `recurrsive analyze` first.');

    const empty = await emptyProject('empty');
    await (await graphAt(empty)).dispose();
    const nothing = await runCli(empty, 'snapshot', 'export', '--output', join(root, 'empty.json'));
    expect(nothing.exitCode).toBe(1);
    expect(nothing.output).toContain('No data found in the knowledge graph.');
    expect(existsSync(join(root, 'none.json')) || existsSync(join(root, 'empty.json'))).toBe(false);
  });
});

describe('recurrsive snapshot import', () => {
  it('imports what an export wrote into another project, and says what it imported', async () => {
    const file = join(root, 'shop.json');
    expect((await runCli(project, 'snapshot', 'export', '--output', file)).exitCode).toBe(0);
    const target = join(root, 'copy');
    await mkdir(target);
    const { output, exitCode } = await runCli(target, 'snapshot', 'import', file);
    expect(exitCode, output).toBe(0);
    expect(output).toContain(`Snapshot version: ${VERSION}`);
    expect(output).toContain('Contains 3 entities and 1 relationship');
    expect(output).toMatch(/Entities imported:\s+3/);
    expect(output).toMatch(/Relationships imported:\s+1/);
    expect(output).toContain('Snapshot imported successfully.');
    expect(await statsOf(target)).toEqual({ entities: 3, relationships: 1 });
    // The same graph: exported again it holds the same records
    const again = join(root, 'copy.json');
    expect((await runCli(target, 'snapshot', 'export', '--output', again)).exitCode).toBe(0);
    const copy = await readSnapshot(again);
    expect(copy.entities).toEqual(expect.arrayContaining([service, login, logout]));
    expect(copy.relationships).toEqual([calls]);
  });

  it('refuses a file that is missing, is not JSON or is not a snapshot, before any graph is created', async () => {
    const target = join(root, 'target');
    await mkdir(target);
    const missing = await runCli(target, 'snapshot', 'import', join(root, 'no-such-file.json'));
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain('Snapshot file not found');

    const notJson = join(root, 'not-json.json');
    await writeFile(notJson, '{ not valid json !!!');
    const corrupt = await runCli(target, 'snapshot', 'import', notJson);
    expect(corrupt.exitCode).toBe(1);
    expect(corrupt.output).toContain('Invalid JSON: the snapshot file could not be parsed.');

    for (const [name, data] of Object.entries({ 'no-lists': { version: VERSION }, 'no-relationships': { version: VERSION, entities: [] }, 'no-entities': { relationships: [] } })) {
      const file = join(root, `${name}.json`);
      await writeFile(file, JSON.stringify(data));
      const refused = await runCli(target, 'snapshot', 'import', file);
      expect(refused.exitCode, name).toBe(1);
      expect(refused.output, name).toContain('Invalid snapshot: Not a snapshot: it must hold an "entities" list and a "relationships" list.');
    }
    expect(existsSync(join(target, '.recurrsive', 'graph.db'))).toBe(false);
  });

  it('refuses a snapshot with a record the graph would not hold, naming it, and imports none of it', async () => {
    const file = join(root, 'bad-record.json');
    await writeFile(file, JSON.stringify({ version: VERSION, entities: [service, { ...login, type: 'no-such-type' }], relationships: [] }));
    const target = await emptyProject('target');
    const { output, exitCode } = await runCli(target, 'snapshot', 'import', file);
    expect(exitCode).toBe(1);
    expect(output).toContain('Invalid snapshot: entities[1] does not match the entity schema. Nothing was imported.');
    expect(existsSync(join(target, '.recurrsive', 'graph.db'))).toBe(false);
  });

  it('imports a snapshot whole or not at all', async () => {
    // The call's target is not in the snapshot: the graph refuses the relationship, and keeps nothing of the import
    const file = join(root, 'dangling.json');
    await writeFile(file, JSON.stringify({ version: VERSION, entities: [login], relationships: [calls] }));
    const target = await emptyProject('target');
    const { output, exitCode } = await runCli(target, 'snapshot', 'import', file);
    expect(exitCode).toBe(1);
    expect(output).toContain('Import failed');
    expect(await statsOf(target)).toEqual({ entities: 0, relationships: 0 });
  });
});
