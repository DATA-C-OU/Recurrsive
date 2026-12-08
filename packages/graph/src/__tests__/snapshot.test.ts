/**
 * The snapshot file: a graph exported and imported through the one format
 * every surface uses, on real SQLite graphs.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { VERSION, type Entity, type EntityType, type Relationship } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../providers/sqlite.js';
import { exportGraphSnapshot, importGraphSnapshot, isSnapshotRefusal, readGraphSnapshot, MAX_SNAPSHOT_RECORDS } from '../snapshot.js';

const at = '2026-12-01T00:00:00.000Z';

function entity(name: string, type: EntityType = 'function'): Entity {
  return {
    id: crypto.randomUUID(), type, name, qualified_name: `src/app.ts:${name}`, source: 'test',
    source_location: { file: 'src/app.ts', start_line: 1, end_line: 2 },
    properties: { exported: true, params: ['a', 'b'] }, tags: ['fixture'],
    created_at: at, updated_at: at, last_seen_at: at,
  };
}

function relationship(from: Entity, to: Entity, type: Relationship['type'] = 'calls'): Relationship {
  return { id: crypto.randomUUID(), type, source_id: from.id, target_id: to.id, properties: { line: 3 }, confidence: 1, source: 'test', created_at: at, updated_at: at };
}

describe('a graph snapshot', () => {
  let source: SqliteGraphClient;
  let target: SqliteGraphClient;
  const file = entity('app.ts', 'file');
  const a = entity('a');
  const b = entity('b');
  const rels = [relationship(file, a, 'contains'), relationship(file, b, 'contains'), relationship(a, b)];

  beforeEach(async () => {
    source = await createSqliteClient({ path: ':memory:' }, true);
    target = await createSqliteClient({ path: ':memory:' }, true);
    await source.upsertMany([a, file, b], rels);
  });

  afterEach(async () => {
    await source.dispose();
    await target.dispose();
  });

  it('holds the whole graph, with counts of what it holds', async () => {
    const snapshot = await exportGraphSnapshot(source, 'sample');
    expect(snapshot).toMatchObject({ version: VERSION, project: 'sample' });
    expect(new Date(snapshot.exported_at).toISOString()).toBe(snapshot.exported_at);
    expect(snapshot.entities).toHaveLength(3);
    expect(snapshot.entities).toEqual(expect.arrayContaining([a, b, file])); // whole records: properties and tags as objects, not JSON text
    expect(snapshot.relationships).toEqual(rels);
    expect(snapshot.stats).toEqual({
      entity_count: 3, relationship_count: 3,
      entity_types: { function: 2, file: 1 },
      relationship_types: { contains: 2, calls: 1 },
    });
    expect(Object.keys(snapshot.stats.entity_types)).toEqual(['function', 'file']); // most first
  });

  it('imports into another graph what the export wrote, through JSON, and says where it came from', async () => {
    const written = JSON.parse(JSON.stringify(await exportGraphSnapshot(source, 'sample'))) as unknown;
    const result = await importGraphSnapshot(target, written);
    expect(result).toMatchObject({ entities: 3, relationships: 3, source_version: VERSION, source_project: 'sample' });
    const again = await exportGraphSnapshot(target, 'copy');
    expect(again.entities).toEqual(expect.arrayContaining([a, b, file]));
    expect(again.relationships).toEqual(expect.arrayContaining(rels));
    expect(again.stats).toMatchObject({ entity_count: 3, relationship_count: 3 });
  });

  it('adds to what the graph holds: records are upserted by id, nothing is removed', async () => {
    const kept = entity('kept');
    await target.upsertEntity(kept);
    await importGraphSnapshot(target, await exportGraphSnapshot(source, 'sample'));
    await importGraphSnapshot(target, await exportGraphSnapshot(source, 'sample')); // a second import changes nothing
    expect((await target.getStats()).totalEntities).toBe(4);
    expect(await target.getEntity(kept.id)).toEqual(kept);
  });

  it('refuses what is not a snapshot, and writes nothing', async () => {
    for (const data of [null, 'text', [], {}, { entities: [] }, { relationships: [] }, { entities: {}, relationships: [] }]) {
      const result = await importGraphSnapshot(target, data);
      expect(result, JSON.stringify(data)).toMatchObject({ code: 'not_a_snapshot' });
    }
    expect((await target.getStats()).totalEntities).toBe(0);
  });

  it('refuses a snapshot with a record that does not match the schema, naming it, and writes none of it', async () => {
    const bad = { ...b, type: 'no-such-type' };
    const entities = await importGraphSnapshot(target, { entities: [a, bad], relationships: [] });
    expect(entities).toEqual({ code: 'invalid_record', message: 'entities[1] does not match the entity schema. Nothing was imported.' });
    const relationships = await importGraphSnapshot(target, { entities: [a, b], relationships: [rels[2], { ...rels[2], confidence: 2 }] });
    expect(relationships).toEqual({ code: 'invalid_record', message: 'relationships[1] does not match the relationship schema. Nothing was imported.' });
    expect((await target.getStats()).totalEntities).toBe(0);
  });

  it('refuses more records than one import holds, before reading any', () => {
    const tooMany = Array.from({ length: MAX_SNAPSHOT_RECORDS + 1 }, () => ({}));
    const result = readGraphSnapshot({ entities: tooMany, relationships: [] });
    expect(result).toMatchObject({ code: 'too_large' });
    expect('code' in result && result.message).toBe('A snapshot import holds at most 200,000 entities and 200,000 relationships; this one has 200,001 and 0.');
  });

  it('writes a snapshot whole or not at all', async () => {
    // A relationship to an entity the snapshot does not hold breaks the graph's foreign key: none of it is kept
    await expect(importGraphSnapshot(target, { entities: [a], relationships: [rels[2]] })).rejects.toThrow();
    expect((await target.getStats()).totalEntities).toBe(0);
  });

  it('says "unknown" for where a snapshot came from when the document does not', async () => {
    const result = await importGraphSnapshot(target, { entities: [a], relationships: [] });
    expect(isSnapshotRefusal(result)).toBe(false);
    expect(result).toEqual({ entities: 1, relationships: 0, source_version: 'unknown', source_project: 'unknown', exported_at: 'unknown' });
  });
});
