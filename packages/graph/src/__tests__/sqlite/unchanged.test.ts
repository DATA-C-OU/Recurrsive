/**
 * An analysis finds again nearly all that the one before found: what has not
 * changed is not written. Whether anything was is asked of SQLite itself, over
 * another connection to the same file (`data_version` moves when a page is).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Entity, Relationship } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../../providers/sqlite.js';

const id = (kind: number, n: number): string => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** What an analysis at that time found: files, each importing the next. */
function found(at: string, files = 50): { entities: Entity[]; relationships: Relationship[] } {
  return {
    entities: Array.from({ length: files }, (_, n) => ({
      id: id(1, n), type: 'file' as const, name: `f${n}.ts`, qualified_name: `src/f${n}.ts`, source: 'engine:app', source_location: { file: `src/f${n}.ts` },
      properties: { lines: n, role: 'source' }, tags: [], created_at: at, updated_at: at,
    })),
    relationships: Array.from({ length: files - 1 }, (_, n) => ({
      id: id(2, n), type: 'imports' as const, source_id: id(1, n), target_id: id(1, n + 1), properties: { dynamic: false }, confidence: 1, source: 'engine:app', created_at: at, updated_at: at,
    })),
  };
}
const [MONDAY, TUESDAY] = ['2026-12-28T00:00:00.000Z', '2026-12-29T00:00:00.000Z'];

let dir: string;
let graph: SqliteGraphClient;
let beside: Database.Database;
const version = (): unknown => beside.pragma('data_version', { simple: true });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-unchanged-'));
  graph = await createSqliteClient({ path: join(dir, 'graph.db') }, true);
  const { entities, relationships } = found(MONDAY);
  await graph.syncSnapshot('engine:app', entities, relationships);
  beside = new Database(join(dir, 'graph.db'), { readonly: true });
});
afterEach(async () => {
  beside.close();
  await graph.dispose();
  await rm(dir, { recursive: true, force: true });
});

describe('a graph synchronized with what an analysis found', () => {
  it('is not written to when the analysis found the same, whenever it did', async () => {
    const before = version();
    const { entities, relationships } = found(TUESDAY);
    expect(await graph.syncSnapshot('engine:app', entities, relationships)).toEqual({ upserted: 99, removed: 0 });
    expect(version()).toBe(before);
    expect(await graph.getEntity(id(1, 3))).toMatchObject({ created_at: MONDAY, updated_at: MONDAY });
  });

  it('has what changed written, and that alone: an entity, a relationship, one that is new, those that are gone', async () => {
    const { entities, relationships } = found(TUESDAY, 51);
    entities[3]!.properties = { lines: 99, role: 'test' };
    relationships[7]!.properties = { dynamic: true };
    const left = { entities: entities.filter((e) => e.id !== id(1, 20)), relationships: relationships.filter((r) => r.source_id !== id(1, 20) && r.target_id !== id(1, 20)) };
    expect(await graph.syncSnapshot('engine:app', left.entities, left.relationships)).toEqual({ upserted: 98, removed: 3 });
    const written = (table: string): unknown[] => beside.prepare(`SELECT id FROM ${table} WHERE updated_at = ? ORDER BY id`).pluck().all(TUESDAY);
    expect(written('entities')).toEqual([id(1, 3), id(1, 50)]);
    expect(written('relationships')).toEqual([id(2, 7), id(2, 49)]);
    expect(await graph.getEntity(id(1, 3))).toMatchObject({ properties: { lines: 99 }, created_at: MONDAY, updated_at: TUESDAY });
    expect(await graph.getEntity(id(1, 20))).toBeNull();
    expect(await graph.getStats()).toMatchObject({ totalEntities: 50, totalRelationships: 48 });
    // What the search and the counts keep of an entity follows it
    expect((await graph.searchEntities('f3.ts')).map((e) => e.id)).toEqual([id(1, 3)]);
    expect((await graph.listEntities({ limit: 100 })).data.find((e) => e.id === id(1, 21))!.dependents).toBe(0);
  });

  it('keeps nothing beside the graph of what a write went through', async () => {
    const { entities, relationships } = found(TUESDAY, 2_000);
    await graph.syncSnapshot('engine:app', entities, relationships);
    expect((await stat(join(dir, 'graph.db'))).size).toBeGreaterThan(500_000);
    expect((await stat(join(dir, 'graph.db-wal'))).size).toBe(0);
  });

  it('leaves the connection as it was: a large write\'s memory is given back', async () => {
    const db = (graph as unknown as { db: Database.Database }).db;
    const settings = (): unknown[] => ['cache_size', 'temp_store'].map((name) => db.pragma(name, { simple: true }));
    const before = settings();
    const { entities, relationships } = found(TUESDAY);
    await graph.upsertMany(entities, relationships);
    expect(settings()).toEqual(before);
    await expect(graph.upsertMany([{ ...entities[0]!, id: null as unknown as string }], [])).rejects.toThrow('Failed to upsert');
    expect(settings()).toEqual(before);
  });
});
