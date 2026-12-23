/**
 * @module __tests__/sqlite/client
 *
 * Comprehensive tests for the SqliteGraphClient using in-memory SQLite.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteGraphClient} from '../../providers/sqlite.js';
import { createSqliteClient } from '../../providers/sqlite.js';
import type { Entity, Relationship, EntityType } from '@recurrsive/core';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const now = new Date().toISOString();

function makeEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    type: (overrides.type ?? 'function') as EntityType,
    name: overrides.name ?? 'testFunc',
    qualified_name: overrides.qualified_name ?? 'src/index.ts:testFunc',
    description: overrides.description ?? 'A test function',
    source: overrides.source ?? 'test-collector',
    source_location: overrides.source_location ?? { file: 'src/index.ts', start_line: 1, end_line: 10 },
    properties: overrides.properties ?? {},
    tags: overrides.tags ?? [],
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
    last_seen_at: overrides.last_seen_at ?? now,
  };
}

function makeRelationship(overrides: Partial<Relationship> = {}): Relationship {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    type: (overrides.type ?? 'calls') as Relationship['type'],
    source_id: overrides.source_id ?? '',
    target_id: overrides.target_id ?? '',
    properties: overrides.properties ?? {},
    confidence: overrides.confidence ?? 1,
    source: overrides.source ?? 'test-collector',
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('SqliteGraphClient', () => {
  let client: SqliteGraphClient;

  beforeEach(async () => {
    client = await createSqliteClient({ path: ':memory:' }, true);
  });

  afterEach(async () => {
    await client.dispose();
  });

  // ── Constructor & Initialization ──────────────────────────────────────

  describe('constructor and initialization', () => {
    it('creates tables via initialize()', async () => {
      // The client is already initialized in beforeEach.
      // Verify tables exist by running a query.
      const result = await client.query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('entities', 'relationships') ORDER BY name",
      );
      const names = (result as Array<{ name: string }>).map((r) => r.name);
      expect(names).toContain('entities');
      expect(names).toContain('relationships');
    });

    it('createSqliteClient with autoMigrate=false does not create tables', async () => {
      const noMigrate = await createSqliteClient({ path: ':memory:' }, false);
      // Trying to upsert should fail because tables don't exist
      const entity = makeEntity();
      await expect(noMigrate.upsertEntity(entity)).rejects.toThrow();
      await noMigrate.dispose();
    });
  });

  // ── upsertEntity (addEntity) ──────────────────────────────────────────

  describe('upsertEntity', () => {
    it('stores and retrieves an entity', async () => {
      const entity = makeEntity({ name: 'myFunction' });
      const result = await client.upsertEntity(entity);
      expect(result).toEqual(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved).not.toBeNull();
      expect(retrieved!.id).toBe(entity.id);
      expect(retrieved!.name).toBe('myFunction');
      expect(retrieved!.type).toBe('function');
    });

    it('upserts (updates) an existing entity', async () => {
      const entity = makeEntity();
      await client.upsertEntity(entity);

      const updated = { ...entity, name: 'updatedName', updated_at: new Date().toISOString() };
      await client.upsertEntity(updated);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.name).toBe('updatedName');
    });
  });

  // ── upsertRelationship (addRelationship) ──────────────────────────────

  describe('upsertRelationship', () => {
    it('stores and retrieves a relationship', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID(), name: 'funcA' });
      const e2 = makeEntity({ id: crypto.randomUUID(), name: 'funcB' });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);

      const rel = makeRelationship({
        source_id: e1.id,
        target_id: e2.id,
        type: 'calls',
      });
      const result = await client.upsertRelationship(rel);
      expect(result).toEqual(rel);

      const rels = await client.getRelationships(e1.id, 'out');
      expect(rels).toHaveLength(1);
      expect(rels[0]!.id).toBe(rel.id);
      expect(rels[0]!.source_id).toBe(e1.id);
      expect(rels[0]!.target_id).toBe(e2.id);
    });

    it('upserts (updates) an existing relationship', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID() });
      const e2 = makeEntity({ id: crypto.randomUUID() });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);

      const rel = makeRelationship({ source_id: e1.id, target_id: e2.id, confidence: 0.5 });
      await client.upsertRelationship(rel);

      const updated = { ...rel, confidence: 0.9, updated_at: new Date().toISOString() };
      await client.upsertRelationship(updated);

      const rels = await client.getRelationships(e1.id, 'out');
      expect(rels).toHaveLength(1);
      expect(rels[0]!.confidence).toBe(0.9);
    });
  });

  // ── getEntity ─────────────────────────────────────────────────────────

  describe('getEntity', () => {
    it('returns entity when found', async () => {
      const entity = makeEntity();
      await client.upsertEntity(entity);

      const result = await client.getEntity(entity.id);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(entity.id);
    });

    it('returns null when not found', async () => {
      const result = await client.getEntity('non-existent-id');
      expect(result).toBeNull();
    });
  });

  // ── getEntities ───────────────────────────────────────────────────────

  describe('getEntities', () => {
    it('returns entities filtered by type', async () => {
      const fn1 = makeEntity({ id: crypto.randomUUID(), type: 'function', name: 'fn1' });
      const fn2 = makeEntity({ id: crypto.randomUUID(), type: 'function', name: 'fn2' });
      const cls = makeEntity({ id: crypto.randomUUID(), type: 'class', name: 'MyClass' });
      await client.upsertEntity(fn1);
      await client.upsertEntity(fn2);
      await client.upsertEntity(cls);

      const functions = await client.getEntities('function');
      expect(functions).toHaveLength(2);
      expect(functions.map((e) => e.name).sort()).toEqual(['fn1', 'fn2']);

      const classes = await client.getEntities('class');
      expect(classes).toHaveLength(1);
      expect(classes[0]!.name).toBe('MyClass');
    });

    it('returns every entity when no type is given, by type and then as stored: the whole graph in one query', async () => {
      const b = makeEntity({ type: 'function', name: 'b' });
      const file = makeEntity({ type: 'file', name: 'index.ts' });
      const a = makeEntity({ type: 'function', name: 'a' });
      for (const e of [b, file, a]) await client.upsertEntity(e);
      expect((await client.getEntities()).map((e) => e.name)).toEqual(['index.ts', 'b', 'a']);
      expect((await client.getEntities('function')).map((e) => e.name)).toEqual(['b', 'a']);
    });

    it('returns empty array when no entities match type', async () => {
      const entity = makeEntity({ type: 'function' });
      await client.upsertEntity(entity);

      const result = await client.getEntities('class');
      expect(result).toEqual([]);
    });

  });

  // ── getRelationships ──────────────────────────────────────────────────

  describe('getRelationships', () => {
    let entityA: Entity;
    let entityB: Entity;
    let entityC: Entity;

    beforeEach(async () => {
      entityA = makeEntity({ id: crypto.randomUUID(), name: 'A' });
      entityB = makeEntity({ id: crypto.randomUUID(), name: 'B' });
      entityC = makeEntity({ id: crypto.randomUUID(), name: 'C' });
      await client.upsertEntity(entityA);
      await client.upsertEntity(entityB);
      await client.upsertEntity(entityC);

      // A -> B (calls), C -> A (imports)
      await client.upsertRelationship(
        makeRelationship({ source_id: entityA.id, target_id: entityB.id, type: 'calls' }),
      );
      await client.upsertRelationship(
        makeRelationship({ source_id: entityC.id, target_id: entityA.id, type: 'imports' }),
      );
    });

    it('returns outgoing relationships with direction="out"', async () => {
      const rels = await client.getRelationships(entityA.id, 'out');
      expect(rels).toHaveLength(1);
      expect(rels[0]!.type).toBe('calls');
      expect(rels[0]!.target_id).toBe(entityB.id);
    });

    it('returns incoming relationships with direction="in"', async () => {
      const rels = await client.getRelationships(entityA.id, 'in');
      expect(rels).toHaveLength(1);
      expect(rels[0]!.type).toBe('imports');
      expect(rels[0]!.source_id).toBe(entityC.id);
    });

    it('returns all relationships with direction="both"', async () => {
      const rels = await client.getRelationships(entityA.id, 'both');
      expect(rels).toHaveLength(2);
    });

    it('defaults to "both" when no direction provided', async () => {
      const rels = await client.getRelationships(entityA.id);
      expect(rels).toHaveLength(2);
    });
  });

  // ── getNeighbors ──────────────────────────────────────────────────────

  describe('getNeighbors', () => {
    it('returns connected entities at depth 1', async () => {
      const eA = makeEntity({ id: crypto.randomUUID(), name: 'A' });
      const eB = makeEntity({ id: crypto.randomUUID(), name: 'B' });
      const eC = makeEntity({ id: crypto.randomUUID(), name: 'C' });
      await client.upsertEntity(eA);
      await client.upsertEntity(eB);
      await client.upsertEntity(eC);

      await client.upsertRelationship(
        makeRelationship({ source_id: eA.id, target_id: eB.id, type: 'calls' }),
      );
      await client.upsertRelationship(
        makeRelationship({ source_id: eB.id, target_id: eC.id, type: 'calls' }),
      );

      const result = await client.getNeighbors(eA.id, 1);
      const entityNames = result.entities.map((e) => e.name).sort();
      expect(entityNames).toContain('A');
      expect(entityNames).toContain('B');
      // C is 2 hops away, should not be included at depth 1
      expect(entityNames).not.toContain('C');
    });

    it('returns deeper entities at depth 2', async () => {
      const eA = makeEntity({ id: crypto.randomUUID(), name: 'A' });
      const eB = makeEntity({ id: crypto.randomUUID(), name: 'B' });
      const eC = makeEntity({ id: crypto.randomUUID(), name: 'C' });
      await client.upsertEntity(eA);
      await client.upsertEntity(eB);
      await client.upsertEntity(eC);

      await client.upsertRelationship(
        makeRelationship({ source_id: eA.id, target_id: eB.id, type: 'calls' }),
      );
      await client.upsertRelationship(
        makeRelationship({ source_id: eB.id, target_id: eC.id, type: 'calls' }),
      );

      const result = await client.getNeighbors(eA.id, 2);
      const entityNames = result.entities.map((e) => e.name).sort();
      expect(entityNames).toContain('A');
      expect(entityNames).toContain('B');
      expect(entityNames).toContain('C');
    });

    it('returns empty for entity with no connections', async () => {
      const lonely = makeEntity({ id: crypto.randomUUID(), name: 'Lonely' });
      await client.upsertEntity(lonely);

      const result = await client.getNeighbors(lonely.id, 1);
      // Should contain at least the starting entity
      expect(result.entities.length).toBeGreaterThanOrEqual(1);
      expect(result.relationships).toHaveLength(0);
    });

    /**
     * A clique of 60 entities (every pair related, both ways: 3,540
     * relationships) reached through a chain from a hub. Enumerating paths
     * there takes tens of millions of rows at depth 3 (and blocks the thread
     * better-sqlite3 runs on); visiting each entity once per distance takes a
     * few thousand.
     */
    async function denseGraph(): Promise<{ hub: Entity; chain: Entity[]; clique: Entity[]; outside: Entity }> {
      const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
      const hub = makeEntity({ id: id(1), name: 'hub' });
      const chain = [makeEntity({ id: id(2), name: 'c1' }), makeEntity({ id: id(3), name: 'c2' })];
      const clique = Array.from({ length: 60 }, (_, i) => makeEntity({ id: id(100 + i), name: `k${i}` }));
      const outside = makeEntity({ id: id(999), name: 'far' });
      const rels: Relationship[] = [
        makeRelationship({ source_id: hub.id, target_id: chain[0]!.id }),
        makeRelationship({ source_id: chain[1]!.id, target_id: chain[0]!.id }), // followed against its direction too
        makeRelationship({ source_id: chain[1]!.id, target_id: clique[0]!.id }),
        makeRelationship({ source_id: clique[59]!.id, target_id: outside.id }),
      ];
      for (const a of clique) for (const b of clique) if (a !== b) rels.push(makeRelationship({ source_id: a.id, target_id: b.id }));
      await client.upsertMany([hub, ...chain, ...clique, outside], rels);
      return { hub, chain, clique, outside };
    }

    it('visits each entity once in a dense graph: every one reached, once, at its shortest distance', async () => {
      const { hub, chain, clique, outside } = await denseGraph();
      const started = Date.now();
      const result = await client.getNeighbors(clique[0]!.id, 3);
      expect(Date.now() - started).toBeLessThan(2000);

      const ids = result.entities.map((e) => e.id);
      expect(new Set(ids).size).toBe(ids.length); // each once
      expect(new Set(ids)).toEqual(new Set([hub.id, ...chain.map((e) => e.id), ...clique.map((e) => e.id), outside.id]));
      expect(result.hops[clique[0]!.id]).toBe(0);
      expect(result.hops[clique[30]!.id]).toBe(1);
      expect(result.hops[chain[1]!.id]).toBe(1);
      expect(result.hops[outside.id]).toBe(2); // through clique[59]
      expect(result.hops[chain[0]!.id]).toBe(2);
      expect(result.hops[hub.id]).toBe(3);
      expect(result.truncated).toBe(false);
      // nearest first
      expect(ids[0]).toBe(clique[0]!.id);
      expect(ids.at(-1)).toBe(hub.id);
      expect(result.relationships).toHaveLength(4 + 60 * 59);
    });

    it('stops at the depth asked for, and counts a relationship against its direction as a hop', async () => {
      const { hub, chain, clique } = await denseGraph();
      const result = await client.getNeighbors(hub.id, 3);
      expect(result.hops).toEqual({ [hub.id]: 0, [chain[0]!.id]: 1, [chain[1]!.id]: 2, [clique[0]!.id]: 3 });
    });

    it('with a limit, keeps the nearest entities (by distance, then id) and says it left some out', async () => {
      const { clique } = await denseGraph();
      const result = await client.getNeighbors(clique[0]!.id, 3, { limit: 10 });
      expect(result.entities).toHaveLength(10);
      expect(result.truncated).toBe(true);
      expect(result.entities.map((e) => result.hops[e.id])).toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      expect(result.entities.slice(1).map((e) => e.id)).toEqual([...result.entities.slice(1).map((e) => e.id)].sort());
      expect(result.relationships.length).toBeLessThanOrEqual(100);
      // a limit the neighbourhood fits in leaves nothing out
      const all = await client.getNeighbors(clique[0]!.id, 3, { limit: 64 });
      expect(all.entities).toHaveLength(64);
      expect(all.truncated).toBe(true); // 64 entities fit, their 3,544 relationships do not fit in 640
      expect((await client.getNeighbors(clique[0]!.id, 1, { limit: 1000 })).truncated).toBe(false);
    });

    it('tells a limit that is exactly filled from one that leaves something out, wherever in the distances it falls', async () => {
      const { hub, chain, clique } = await denseGraph();
      const reached = async (depth: number, limit: number) => { const r = await client.getNeighbors(hub.id, depth, { limit }); return [r.entities.length, r.truncated]; };
      // hub, c1 and c2: the third is two away, and the clique begins after it
      expect(await reached(2, 3)).toEqual([3, false]);
      expect(await reached(3, 3)).toEqual([3, true]); // filled at distance 2, with more at 3
      expect(await reached(3, 2)).toEqual([2, true]); // filled at distance 1
      expect(await reached(3, 1)).toEqual([1, true]); // the entity itself
      expect(await reached(3, 4)).toEqual([4, false]); // the fourth, at 3, is the last within reach
      expect((await client.getNeighbors(hub.id, 3, { limit: 4 })).hops).toEqual({ [hub.id]: 0, [chain[0]!.id]: 1, [chain[1]!.id]: 2, [clique[0]!.id]: 3 });
    });

    it('reads without writing: no temporary table is made on the way', async () => {
      const { hub } = await denseGraph();
      const before = await client.query('SELECT name FROM sqlite_temp_master');
      await client.getNeighbors(hub.id, 3);
      expect(await client.query('SELECT name FROM sqlite_temp_master')).toEqual(before);
    });
  });

  describe('listRelationships', () => {
    it('lists the relationships as stored, a page at a time, of one type or all, with how many there are', async () => {
      const [x, y, z] = [makeEntity({ name: 'x' }), makeEntity({ name: 'y' }), makeEntity({ name: 'z' })];
      for (const e of [x, y, z]) await client.upsertEntity(e);
      const rels = [
        makeRelationship({ type: 'calls', source_id: x.id, target_id: y.id }),
        makeRelationship({ type: 'imports', source_id: y.id, target_id: z.id }),
        makeRelationship({ type: 'calls', source_id: z.id, target_id: x.id }),
      ];
      for (const r of rels) await client.upsertRelationship(r);

      const all = await client.listRelationships();
      expect(all.total).toBe(3);
      expect(all.data.map((r) => r.id)).toEqual(rels.map((r) => r.id)); // each once, in the order stored
      expect(all.data[0]).toEqual(rels[0]); // whole relationships, as getRelationships returns them

      const calls = await client.listRelationships({ type: 'calls' });
      expect(calls).toMatchObject({ total: 2 });
      expect(calls.data.map((r) => r.id)).toEqual([rels[0]!.id, rels[2]!.id]);

      // A page says how many there are in all, not how many it holds
      const page = await client.listRelationships({ limit: 1, offset: 1 });
      expect(page.total).toBe(3);
      expect(page.data.map((r) => r.id)).toEqual([rels[1]!.id]);
      expect(await client.listRelationships({ type: 'no-such-type' })).toEqual({ data: [], total: 0 });
    });
  });

  describe('upsertMany', () => {
    it('writes everything in one transaction, or nothing when one record fails', async () => {
      const a = makeEntity();
      const b = makeEntity();
      await client.upsertMany([a, b], [makeRelationship({ source_id: a.id, target_id: b.id })]);
      expect((await client.getStats()).totalEntities).toBe(2);
      // a relationship to an entity that does not exist breaks the foreign key: the whole import is undone
      const c = makeEntity();
      await expect(client.upsertMany([c], [makeRelationship({ source_id: c.id, target_id: crypto.randomUUID() })])).rejects.toThrow();
      expect(await client.getEntity(c.id)).toBeNull();
    });
  });

  // ── searchEntities (via query) ────────────────────────────────────────

  describe('search entities via query', () => {
    it('finds entities by name pattern with SQL LIKE', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID(), name: 'getUserById', qualified_name: 'api:getUserById' });
      const e2 = makeEntity({ id: crypto.randomUUID(), name: 'getProducts', qualified_name: 'api:getProducts' });
      const e3 = makeEntity({ id: crypto.randomUUID(), name: 'setPassword', qualified_name: 'auth:setPassword' });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);
      await client.upsertEntity(e3);

      const results = await client.query(
        "SELECT * FROM entities WHERE name LIKE '%get%'",
      );
      expect(results).toHaveLength(2);
    });

    it('finds entities by qualified name pattern', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID(), name: 'handler', qualified_name: 'api/users:handler' });
      const e2 = makeEntity({ id: crypto.randomUUID(), name: 'handler', qualified_name: 'api/products:handler' });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);

      const results = await client.query(
        "SELECT * FROM entities WHERE qualified_name LIKE '%users%'",
      );
      expect(results).toHaveLength(1);
    });

    it('takes values by position and by name', async () => {
      await client.upsertEntity(makeEntity({ id: crypto.randomUUID(), name: 'one', qualified_name: 'src/one.ts' }));
      await client.upsertEntity(makeEntity({ id: crypto.randomUUID(), name: 'two', qualified_name: 'src/two.ts' }));
      const name = (rows: unknown[]) => (rows as Array<{ name: string }>).map((r) => r.name);
      expect(name(await client.query('SELECT name FROM entities WHERE qualified_name = ?', ['src/one.ts']))).toEqual(['one']);
      expect(name(await client.query('SELECT name FROM entities WHERE qualified_name = $path', { path: 'src/two.ts' }))).toEqual(['two']);
    });
  });

  // ── deleteEntity ──────────────────────────────────────────────────────

  describe('deleteEntity', () => {
    it('removes entity and returns true', async () => {
      const entity = makeEntity();
      await client.upsertEntity(entity);

      const deleted = await client.deleteEntity(entity.id);
      expect(deleted).toBe(true);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved).toBeNull();
    });

    it('returns false when entity does not exist', async () => {
      const deleted = await client.deleteEntity('non-existent-id');
      expect(deleted).toBe(false);
    });

    it('removes associated relationships when entity is deleted', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID(), name: 'A' });
      const e2 = makeEntity({ id: crypto.randomUUID(), name: 'B' });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);

      const rel = makeRelationship({ source_id: e1.id, target_id: e2.id });
      await client.upsertRelationship(rel);

      await client.deleteEntity(e1.id);

      // Relationship should be gone
      const rels = await client.getRelationships(e2.id);
      expect(rels).toHaveLength(0);
    });
  });

  // ── deleteRelationship ────────────────────────────────────────────────

  describe('deleteRelationship', () => {
    it('removes a specific relationship', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID() });
      const e2 = makeEntity({ id: crypto.randomUUID() });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);

      const rel = makeRelationship({ source_id: e1.id, target_id: e2.id });
      await client.upsertRelationship(rel);

      const deleted = await client.deleteRelationship(rel.id);
      expect(deleted).toBe(true);

      const rels = await client.getRelationships(e1.id, 'out');
      expect(rels).toHaveLength(0);
    });

    it('returns false for non-existent relationship', async () => {
      const deleted = await client.deleteRelationship('non-existent');
      expect(deleted).toBe(false);
    });
  });

  // ── getStats ──────────────────────────────────────────────────────────

  describe('getStats', () => {
    it('returns entity and relationship counts', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID(), type: 'function' });
      const e2 = makeEntity({ id: crypto.randomUUID(), type: 'function' });
      const e3 = makeEntity({ id: crypto.randomUUID(), type: 'class' });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);
      await client.upsertEntity(e3);

      await client.upsertRelationship(
        makeRelationship({ source_id: e1.id, target_id: e2.id, type: 'calls' }),
      );
      await client.upsertRelationship(
        makeRelationship({ source_id: e3.id, target_id: e1.id, type: 'contains' }),
      );

      const stats = await client.getStats();
      expect(stats.totalEntities).toBe(3);
      expect(stats.totalRelationships).toBe(2);
      expect(stats.entityCountsByType['function']).toBe(2);
      expect(stats.entityCountsByType['class']).toBe(1);
      expect(stats.relationshipCountsByType['calls']).toBe(1);
      expect(stats.relationshipCountsByType['contains']).toBe(1);
    });

    it('returns zero counts for empty database', async () => {
      const stats = await client.getStats();
      expect(stats.totalEntities).toBe(0);
      expect(stats.totalRelationships).toBe(0);
      expect(stats.entityCountsByType).toEqual({});
      expect(stats.relationshipCountsByType).toEqual({});
    });
  });

  // ── clear (via query) ─────────────────────────────────────────────────

  describe('clear database', () => {
    it('empties all data with DELETE queries', async () => {
      const e1 = makeEntity({ id: crypto.randomUUID() });
      const e2 = makeEntity({ id: crypto.randomUUID() });
      await client.upsertEntity(e1);
      await client.upsertEntity(e2);
      await client.upsertRelationship(
        makeRelationship({ source_id: e1.id, target_id: e2.id }),
      );

      // Clear relationships first (foreign key constraints)
      await client.query('DELETE FROM relationships');
      await client.query('DELETE FROM entities');

      const stats = await client.getStats();
      expect(stats.totalEntities).toBe(0);
      expect(stats.totalRelationships).toBe(0);
    });
  });

  // ── dispose ───────────────────────────────────────────────────────────

  describe('dispose', () => {
    it('closes the connection', async () => {
      const disposable = await createSqliteClient({ path: ':memory:' }, true);
      await disposable.dispose();

      // After dispose, any operation should fail because it tries to reopen
      // (which for :memory: creates a new empty database)
      // Let's verify dispose is idempotent
      await disposable.dispose(); // should not throw
    });
  });

  // ── Entity with properties (serialization) ────────────────────────────

  describe('entity properties serialization', () => {
    it('correctly serializes and deserializes complex properties', async () => {
      const entity = makeEntity({
        properties: {
          parameters: [{ name: 'id', type: 'string' }],
          return_type: 'Promise<User>',
          is_async: true,
          nested: { a: { b: { c: 42 } } },
          array: [1, 2, 3],
        },
      });
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.properties).toEqual(entity.properties);
      expect((retrieved!.properties as any).parameters).toEqual([{ name: 'id', type: 'string' }]);
      expect((retrieved!.properties as any).is_async).toBe(true);
      expect((retrieved!.properties as any).nested.a.b.c).toBe(42);
    });

    it('handles empty properties object', async () => {
      const entity = makeEntity({ properties: {} });
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.properties).toEqual({});
    });
  });

  // ── Entity with tags ──────────────────────────────────────────────────

  describe('entity tags serialization', () => {
    it('correctly stores and retrieves tags array', async () => {
      const entity = makeEntity({ tags: ['api', 'authenticated', 'v2'] });
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.tags).toEqual(['api', 'authenticated', 'v2']);
    });

    it('handles empty tags array', async () => {
      const entity = makeEntity({ tags: [] });
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.tags).toEqual([]);
    });
  });

  // ── source_location serialization ─────────────────────────────────────

  describe('source_location serialization', () => {
    it('correctly round-trips source_location', async () => {
      const entity = makeEntity({
        source_location: {
          file: 'src/handler.ts',
          start_line: 10,
          end_line: 25,
          start_column: 0,
          end_column: 1,
          repository: 'my-repo',
          commit: 'abc123',
        },
      });
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      expect(retrieved!.source_location).toEqual(entity.source_location);
    });

    it('handles null/missing source_location', async () => {
      // Create an entity explicitly without source_location
      const entity: Entity = {
        ...makeEntity(),
        id: crypto.randomUUID(),
        source_location: undefined,
      };
      await client.upsertEntity(entity);

      const retrieved = await client.getEntity(entity.id);
      // When source_location is stored as null, rowToEntity returns undefined
      expect(retrieved!.source_location).toBeUndefined();
    });
  });

  // ── query method ──────────────────────────────────────────────────────

  describe('query', () => {
    it('executes SELECT queries and returns rows', async () => {
      const e = makeEntity({ id: crypto.randomUUID(), name: 'test' });
      await client.upsertEntity(e);

      const rows = await client.query('SELECT id, name FROM entities');
      expect(rows).toHaveLength(1);
      expect((rows[0] as any).name).toBe('test');
    });

    it('executes mutation queries and returns changes info', async () => {
      const e = makeEntity({ id: crypto.randomUUID(), name: 'toDelete' });
      await client.upsertEntity(e);

      const result = await client.query(`DELETE FROM entities WHERE id = '${e.id}'`);
      expect(result).toHaveLength(1);
      expect((result[0] as any).changes).toBe(1);
    });
  });

  // ── Search ────────────────────────────────────────────────────────────

  describe('searchEntities', () => {
    it('finds entities by name', async () => {
      await client.upsertEntity(makeEntity({ name: 'authenticateUser', qualified_name: 'auth:authenticateUser' }));
      await client.upsertEntity(makeEntity({ name: 'processPayment', qualified_name: 'billing:processPayment' }));
      await client.upsertEntity(makeEntity({ name: 'validateToken', qualified_name: 'auth:validateToken' }));

      const results = await client.searchEntities('authenticate');
      expect(results.length).toBe(1);
      expect(results[0]!.name).toBe('authenticateUser');
    });

    it('searches across name and qualified_name', async () => {
      await client.upsertEntity(makeEntity({ name: 'handler', qualified_name: 'auth:loginHandler' }));

      const results = await client.searchEntities('login');
      expect(results.length).toBe(1);
      expect(results[0]!.name).toBe('handler');
    });

    it('searches description field', async () => {
      await client.upsertEntity(makeEntity({ name: 'processData', description: 'Handles database connection pooling' }));

      const results = await client.searchEntities('pooling');
      expect(results.length).toBe(1);
      expect(results[0]!.name).toBe('processData');
    });

    it('returns multiple matches', async () => {
      await client.upsertEntity(makeEntity({ name: 'authLogin', qualified_name: 'auth:login' }));
      await client.upsertEntity(makeEntity({ name: 'authLogout', qualified_name: 'auth:logout' }));
      await client.upsertEntity(makeEntity({ name: 'paymentProcess', qualified_name: 'billing:process' }));

      const results = await client.searchEntities('auth');
      expect(results.length).toBe(2);
    });

    it('filters by entity type', async () => {
      await client.upsertEntity(makeEntity({ name: 'authFunc', type: 'function' as EntityType }));
      await client.upsertEntity(makeEntity({ name: 'authModule', type: 'module' as EntityType }));

      const results = await client.searchEntities('auth', { type: 'function' });
      expect(results.length).toBe(1);
      expect(results[0]!.type).toBe('function');
    });

    it('respects limit option', async () => {
      for (let i = 0; i < 10; i++) {
        await client.upsertEntity(makeEntity({ name: `testEntity${i}`, qualified_name: `test:entity${i}` }));
      }

      const results = await client.searchEntities('test', { limit: 3 });
      expect(results.length).toBe(3);
    });

    it('returns empty array for no matches', async () => {
      await client.upsertEntity(makeEntity({ name: 'something' }));

      const results = await client.searchEntities('zzzznonexistent');
      expect(results.length).toBe(0);
    });

    it('handles empty query string', async () => {
      const results = await client.searchEntities('');
      expect(results.length).toBe(0);
    });

    it('reflects entity updates in search results', async () => {
      const entity = makeEntity({ name: 'oldName', qualified_name: 'test:oldName' });
      await client.upsertEntity(entity);

      // Update the entity name
      entity.name = 'newAuthName';
      entity.qualified_name = 'test:newAuthName';
      entity.updated_at = new Date().toISOString();
      await client.upsertEntity(entity);

      const oldResults = await client.searchEntities('oldName');
      expect(oldResults.length).toBe(0);

      const newResults = await client.searchEntities('newAuth');
      expect(newResults.length).toBe(1);
    });

    it('removes deleted entities from search index', async () => {
      const entity = makeEntity({ name: 'toBeDeleted' });
      await client.upsertEntity(entity);

      let results = await client.searchEntities('toBeDeleted');
      expect(results.length).toBe(1);

      await client.deleteEntity(entity.id);

      results = await client.searchEntities('toBeDeleted');
      expect(results.length).toBe(0);
    });

    it('finds a term anywhere inside a name, whatever its case', async () => {
      for (const name of ['runAnalysis', 'getAnalysisCache', 'analysis.ts', 'ANALYSIS_LIMIT', 'unrelated']) {
        await client.upsertEntity(makeEntity({ name, qualified_name: `src/x.ts:${name}`, description: 'x' }));
      }
      const names = (q: string) => client.searchEntities(q).then((r) => r.map((e) => e.name).sort());
      const all = ['ANALYSIS_LIMIT', 'analysis.ts', 'getAnalysisCache', 'runAnalysis'];
      expect(await names('analysis')).toEqual(all);
      expect(await names('Analysis')).toEqual(all);
      expect(await names('nAnal')).toEqual(['runAnalysis']);
    });

    it('finds a term too short for the index by reading the entities', async () => {
      await client.upsertEntity(makeEntity({ name: 'db', qualified_name: 'src/db.ts:db', description: 'x' }));
      await client.upsertEntity(makeEntity({ name: 'openDb', qualified_name: 'src/open.ts:openDb', description: 'x', type: 'class' as EntityType }));
      await client.upsertEntity(makeEntity({ name: 'other', qualified_name: 'src/other.ts:other', description: 'x' }));
      expect((await client.searchEntities('db')).map((e) => e.name)).toEqual(['db', 'openDb']);
      expect((await client.searchEntities('DB', { type: 'class' })).map((e) => e.name)).toEqual(['openDb']);
      // a short term beside a long one: both are looked for
      expect((await client.searchEntities('db other')).map((e) => e.name).sort()).toEqual(['db', 'openDb', 'other']);
    });

    it('ranks the same way every time: the name that is the query, more terms in the name, a name that begins with it, the shorter name; names before paths and descriptions', async () => {
      const add = (name: string, qualified_name: string, description = 'x') => client.upsertEntity(makeEntity({ name, qualified_name, description }));
      await add('helper', 'src/graph/helper.ts:helper');          // "graph" in the path only
      await add('render', 'src/ui.ts:render', 'Draws the graph'); // in the description only
      await add('createGraphClient', 'src/client.ts:createGraphClient');
      await add('graphClient', 'src/client.ts:graphClient');
      await add('GraphStats', 'src/types.ts:GraphStats');
      await add('graph', 'src/graph.ts:graph');
      await add('Graph', 'src/a.ts:Graph');
      const order = (await client.searchEntities('graph')).map((e) => e.name);
      expect(order).toEqual(['Graph', 'graph', 'GraphStats', 'graphClient', 'createGraphClient', 'helper', 'render']);
      expect((await client.searchEntities('graph')).map((e) => e.name)).toEqual(order);
      // a path finds what it names before what is inside it, whole or by its end
      await client.upsertEntity(makeEntity({ name: 'client.ts', qualified_name: 'src/client.ts', description: 'x', type: 'file' as EntityType }));
      await client.upsertEntity(makeEntity({ name: 'client.ts', qualified_name: 'lib/other/src/client.ts', description: 'x', type: 'file' as EntityType }));
      await add('go', 'src/client.ts#go');
      expect((await client.searchEntities('src/client.ts')).map((e) => e.qualified_name).slice(0, 3)).toEqual(['src/client.ts', 'lib/other/src/client.ts', 'src/client.ts#go']);
      expect((await client.searchEntities('SRC/Client.ts', { limit: 1 })).map((e) => e.qualified_name)).toEqual(['src/client.ts']);
      // two terms: the names holding both come before the names holding one
      expect((await client.searchEntities('graph client')).map((e) => e.name).slice(0, 2)).toEqual(['graphClient', 'createGraphClient']);
      expect((await client.searchEntities('graph', { limit: 2 })).map((e) => e.name)).toEqual(['Graph', 'graph']);
    });

    it('reads the query as text, never as search syntax', async () => {
      await client.upsertEntity(makeEntity({ name: 'say "hello"', qualified_name: 'src/a.ts:say', description: '100% done' }));
      await client.upsertEntity(makeEntity({ name: 'NOT_FOUND', qualified_name: 'src/b.ts:NOT_FOUND', description: 'x' }));
      expect((await client.searchEntities('"hello"')).map((e) => e.name)).toEqual(['say "hello"']);
      expect((await client.searchEntities('100%')).map((e) => e.name)).toEqual(['say "hello"']);
      expect((await client.searchEntities('NOT_FOUND')).map((e) => e.name)).toEqual(['NOT_FOUND']);
      for (const q of ['*', '"', 'a OR', 'name:x', '-', '(', 'NEAR(', "it's"]) {
        await expect(client.searchEntities(q), q).resolves.toBeInstanceOf(Array);
      }
    });

    it('returns properly typed entities', async () => {
      await client.upsertEntity(makeEntity({
        name: 'testSearch',
        type: 'endpoint' as EntityType,
        properties: { method: 'GET', path: '/api/health' },
        tags: ['api', 'health'],
      }));

      const results = await client.searchEntities('testSearch');
      expect(results.length).toBe(1);
      expect(results[0]!.type).toBe('endpoint');
      expect(results[0]!.properties).toEqual({ method: 'GET', path: '/api/health' });
      expect(results[0]!.tags).toEqual(['api', 'health']);
    });
  });
});
