/**
 * The graph store's migrations on real SQLite databases: applied once, in
 * order, each whole or not at all; and what each one leaves behind.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, MIGRATIONS, type Migration } from '../../migrations/index.js';
import { createSqliteClient } from '../../providers/sqlite.js';

const at = '2026-12-01T00:00:00.000Z';
const ALL = ['001_initial_schema', '002_entity_search', '003_drop_word_index', '004_connections_by_kind', '005_entity_names', '006_dependents', '007_entity_text', '008_code_of_the_product', '009_seen_by_the_latest'];
let dir = '';
let file = '';
let db: Database.Database;

const recorded = (): string[] => (db.prepare('SELECT name FROM recurrsive_migrations ORDER BY id').all() as Array<{ name: string }>).map((r) => r.name);
const objects = (type: 'table' | 'trigger' | 'index'): string[] =>
  (db.prepare(`SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name`).all(type) as Array<{ name: string }>).map((r) => r.name);
const addEntity = (name: string): void => {
  db.prepare(`INSERT INTO entities (id, type, name, qualified_name, description, source, created_at, updated_at, last_seen_at) VALUES (?, 'function', ?, ?, NULL, 'test', '${at}', '${at}', '${at}')`)
    .run(crypto.randomUUID(), name, `src/state.ts:${name}`);
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-graph-migrate-'));
  file = join(dir, 'graph.db');
  db = new Database(file);
});

afterEach(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

describe('migrate', () => {
  it('applies every migration to a new database, in order, and records each', () => {
    expect(MIGRATIONS.map((m) => m.name)).toEqual(ALL);
    expect(new Set(MIGRATIONS.map((m) => m.name)).size).toBe(MIGRATIONS.length);
    expect(migrate(db)).toEqual(ALL);
    expect(recorded()).toEqual(ALL);
    expect(objects('table')).toEqual(expect.arrayContaining(['entities', 'relationships', 'recurrsive_migrations', 'entities_search']));
    // An entity's relationships are read by kind from either end: one index each way, and none of those they replaced
    expect(objects('index').filter((i) => i.startsWith('idx_relationships'))).toEqual(['idx_relationships_from', 'idx_relationships_to', 'idx_relationships_type']);
    // One search index, kept by its triggers; the word index of the first schema is gone. And the count of what depends on an entity, kept by three
    expect(objects('trigger')).toEqual(['entities_search_delete', 'entities_search_insert', 'entities_search_update', 'relationships_dependent_added', 'relationships_dependent_moved', 'relationships_dependent_removed']);
    expect(objects('table').filter((t) => t.startsWith('entities_fts'))).toEqual([]);
  });

  it('leaves the entities in the order a listing gives them, read from an index: no page sorts, and none reads what it passes over', () => {
    migrate(db);
    const plan = (sql: string, ...values: unknown[]): string[] => (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values) as Array<{ detail: string }>).map((step) => step.detail);
    expect(plan('SELECT * FROM entities ORDER BY dependents DESC, type, rowid LIMIT 50 OFFSET 200000')).toEqual(['SCAN entities USING INDEX idx_entities_listed']);
    expect(plan('SELECT * FROM entities WHERE type = ? ORDER BY dependents DESC, type, rowid LIMIT 50 OFFSET 200000', 'file')).toEqual(['SEARCH entities USING INDEX idx_entities_listed_of_type (type=?)']);
    // The index on the type alone is gone: the one that begins with it counts a type as well
    expect(objects('index').filter((i) => i.startsWith('idx_entities_') && !i.includes('name'))).toEqual(['idx_entities_listed', 'idx_entities_listed_of_type', 'idx_entities_source', 'idx_entities_text']);
    expect(plan('SELECT COUNT(*) FROM entities WHERE type = ?', 'file')).toEqual(['SEARCH entities USING COVERING INDEX idx_entities_listed_of_type (type=?)']);
  });

  it('applies nothing to a database that is up to date', () => {
    migrate(db);
    addEntity('runAnalysis');
    expect(migrate(db)).toEqual([]);
    expect(recorded()).toEqual(ALL);
    expect(db.prepare('SELECT COUNT(*) AS n FROM entities').get()).toEqual({ n: 1 });
  });

  it('leaves an index that counts an entity\'s relationships by kind without reading them, from either end', () => {
    migrate(db);
    for (const [end, index] of [['source_id', 'idx_relationships_from'], ['target_id', 'idx_relationships_to']]) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT type, COUNT(*) FROM relationships WHERE ${end} = ? GROUP BY type`).all('x') as Array<{ detail: string }>;
      expect(plan.map((step) => step.detail)).toEqual([`SEARCH relationships USING COVERING INDEX ${index} (${end}=?)`]);
    }
  });

  it('leaves an index that gives the entities in the order of their names without reading them', () => {
    migrate(db);
    expect(objects('index').filter((i) => i.startsWith('idx_entities') && i.includes('name'))).toEqual(['idx_entities_name']); // the one on the names alone gave way to idx_entities_text (007)
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT id FROM entities ORDER BY qualified_name, id LIMIT 10').all() as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail)).toEqual(['SCAN entities USING COVERING INDEX idx_entities_text']);
  });

  it('leaves an index that holds what every entity is called, so looking through it all reads no row', () => {
    migrate(db);
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT id FROM entities WHERE instr(lower(name), 'db') > 0 OR instr(lower(qualified_name), 'db') > 0 OR instr(lower(coalesce(description, '')), 'db') > 0 ORDER BY beside_product, length(name), qualified_name, id`).all() as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail)).toEqual(['SCAN entities USING COVERING INDEX idx_entities_text', 'USE TEMP B-TREE FOR ORDER BY']);
  });

  it('applies only what a database written by an earlier release lacks', () => {
    expect(migrate(db, [MIGRATIONS[0]!])).toEqual(['001_initial_schema']);
    expect(objects('table')).not.toContain('entities_search');
    expect(migrate(db)).toEqual(ALL.slice(1));
  });

  it('applies a migration whole or not at all, and keeps the ones before it', () => {
    const broken: Migration = { name: '900_broken', statements: ['CREATE TABLE half_made (id TEXT);', 'CREATE TABLE half_made (id TEXT);'] };
    const after: Migration = { name: '901_after', statements: ['CREATE TABLE never_reached (id TEXT);'] };
    expect(() => migrate(db, [...MIGRATIONS, broken, after])).toThrow(/half_made/);
    expect(recorded()).toEqual(ALL);
    expect(objects('table')).not.toContain('half_made');
    expect(objects('table')).not.toContain('never_reached');
  });

  it('is applied once when two connections open the same new file', () => {
    const other = new Database(file);
    try {
      expect([...migrate(db), ...migrate(other)]).toEqual(ALL);
    } finally {
      other.close();
    }
  });
});

describe('002_entity_search on a graph written by the first schema', () => {
  beforeEach(() => {
    migrate(db, [MIGRATIONS[0]!]);
    addEntity('runAnalysis');
    addEntity('analysisOf');
  });

  it('fills the trigram index from the entities already stored, and search finds what the word index missed', async () => {
    // The word index: only the name that begins with the term
    expect(db.prepare(`SELECT e.name FROM entities_fts f JOIN entities e ON e.id = f.id WHERE entities_fts MATCH '"analysis"*'`).all()).toEqual([{ name: 'analysisOf' }]);
    db.close();

    const client = await createSqliteClient({ path: file }, true);
    expect((await client.searchEntities('analysis')).map((e) => e.name)).toEqual(['analysisOf', 'runAnalysis']);
    // Writes after the migration reach the index through its triggers
    const [first] = await client.getEntities();
    await client.query('DELETE FROM entities WHERE id = ?', [first!.id]);
    expect(await client.searchEntities('analysis')).toHaveLength(1);
    // The index holds exactly what the table holds (SQLite's own check throws when it does not)
    await expect(client.query(`INSERT INTO entities_search(entities_search) VALUES ('integrity-check')`)).resolves.toBeDefined();
    await client.dispose();
    db = new Database(file);
  });

  it('002 leaves the word index in place and current, so the release before it can still run on the graph', () => {
    expect(migrate(db, MIGRATIONS.slice(0, 2))).toEqual(['002_entity_search']);
    addEntity('analysisLater');
    const words = db.prepare(`SELECT e.name FROM entities_fts f JOIN entities e ON e.id = f.id WHERE entities_fts MATCH '"analysis"*' ORDER BY e.name`).all();
    expect(words).toEqual([{ name: 'analysisLater' }, { name: 'analysisOf' }]);
    db.exec(`INSERT INTO entities_fts(entities_fts) VALUES ('integrity-check')`);
  });
});

describe('003_drop_word_index: the contract step, a release after nothing reads the word index', () => {
  it('removes the word index and its triggers from a graph the release before wrote, and nothing else', async () => {
    migrate(db, MIGRATIONS.slice(0, 2));
    addEntity('runAnalysis');
    addEntity('analysisOf');
    const before = db.prepare('SELECT id, name FROM entities ORDER BY name').all();
    expect(migrate(db, MIGRATIONS.slice(0, 3))).toEqual(['003_drop_word_index']);
    expect(objects('table').filter((t) => t.startsWith('entities_fts'))).toEqual([]);
    expect(objects('trigger')).toEqual(['entities_search_delete', 'entities_search_insert', 'entities_search_update']);
    // The entities are what they were, writes still work, and search answers from the trigram index
    expect(db.prepare('SELECT id, name FROM entities ORDER BY name').all()).toEqual(before);
    addEntity('lateAnalysis');
    db.close();
    const client = await createSqliteClient({ path: file }, true);
    expect((await client.searchEntities('analysis')).map((e) => e.name)).toEqual(['analysisOf', 'runAnalysis', 'lateAnalysis']);
    await client.dispose();
    db = new Database(file);
  });
});

describe('006_dependents on a graph the release before wrote', () => {
  const ids: Record<string, string> = {};
  const add = (name: string, type = 'file'): void => {
    ids[name] = crypto.randomUUID();
    db.prepare(`INSERT INTO entities (id, type, name, qualified_name, description, source, created_at, updated_at, last_seen_at) VALUES (?, ?, ?, ?, NULL, 'test', '${at}', '${at}', '${at}')`).run(ids[name], type, name, `src/${name}`);
  };
  const relate = (type: string, from: string, to: string): void => {
    db.prepare(`INSERT INTO relationships (id, type, source_id, target_id, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'test', '${at}', '${at}')`).run(crypto.randomUUID(), type, ids[from], ids[to]);
  };
  const kept = (): unknown[] => db.prepare('SELECT name, dependents FROM entities WHERE dependents <> 0 ORDER BY name').all();

  beforeEach(() => {
    migrate(db, MIGRATIONS.slice(0, 5));
    for (const name of ['db.ts', 'a.ts', 'b.ts', 'alone.ts']) add(name);
    add('pg', 'dependency');
    relate('imports', 'a.ts', 'db.ts');
    relate('imports', 'b.ts', 'db.ts');
    relate('imports', 'db.ts', 'pg');
    relate('depends_on', 'db.ts', 'pg');
    relate('contains', 'a.ts', 'alone.ts');
  });

  it('counts what the graph already holds, and keeps counting what is written after', () => {
    expect(migrate(db)).toEqual(['006_dependents', '007_entity_text', '008_code_of_the_product', '009_seen_by_the_latest']);
    expect(kept()).toEqual([{ name: 'db.ts', dependents: 2 }, { name: 'pg', dependents: 1 }]);
    relate('imports', 'alone.ts', 'db.ts');
    expect(kept()).toEqual([{ name: 'db.ts', dependents: 3 }, { name: 'pg', dependents: 1 }]);
    // An entity deleted takes its relationships with it: db.ts is imported by b.ts and alone.ts, and nothing needs the package
    db.prepare('DELETE FROM entities WHERE id = ?').run(ids['a.ts']);
    expect(kept()).toEqual([{ name: 'db.ts', dependents: 2 }, { name: 'pg', dependents: 1 }]);
    db.prepare('DELETE FROM relationships WHERE source_id = ? AND type = ?').run(ids['db.ts'], 'imports');
    expect(kept()).toEqual([{ name: 'db.ts', dependents: 2 }, { name: 'pg', dependents: 1 }]);
    db.prepare('DELETE FROM relationships WHERE source_id = ?').run(ids['db.ts']);
    expect(kept()).toEqual([{ name: 'db.ts', dependents: 2 }]);
  });

  it('counts the kinds of dependence the product names, and no other', async () => {
    const { DEPENDENCE } = await import('../../providers/types.js');
    const { DEPENDENTS } = await import('../../migrations/006_dependents.js');
    const named = new Set(DEPENDENTS.statements.flatMap((sql) => [...sql.matchAll(/IN \(([^()]+)\)/g)]).flatMap(([, kinds]) => kinds!.split(',').map((kind) => kind.trim().replace(/'/g, ''))).filter((kind) => !/target_id/.test(kind)));
    // A change of DEPENDENCE is a new migration that replaces the triggers and counts again: this one is released
    expect([...named].sort()).toEqual([...DEPENDENCE].sort());
  });

  it('keeps search current when a text of an entity changes, and leaves it alone when only its count does', async () => {
    migrate(db);
    expect(db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'entities_search_update'`).pluck().get()).toContain('AFTER UPDATE OF name, qualified_name, description ON entities');
    db.prepare(`UPDATE entities SET name = 'store.ts', qualified_name = 'src/store.ts' WHERE id = ?`).run(ids['db.ts']);
    relate('imports', 'alone.ts', 'db.ts');
    db.close();
    const client = await createSqliteClient({ path: file }, true);
    expect((await client.searchEntities('store')).map((e) => e.name)).toEqual(['store.ts']);
    expect(await client.searchEntities('db.ts')).toEqual([]);
    // The index holds exactly what the table holds (SQLite's own check throws when it does not)
    await expect(client.query(`INSERT INTO entities_search(entities_search) VALUES ('integrity-check')`)).resolves.toBeDefined();
    expect((await client.listEntities({ limit: 2 })).data.map((e) => [e.name, e.dependents])).toEqual([['store.ts', 3], ['pg', 1]]);
    await client.dispose();
    db = new Database(file);
  });
});

describe('008_code_of_the_product on a graph the release before wrote', () => {
  it('marks what stands beside the product by the role it was stored with; what had none counts as the product\'s', () => {
    migrate(db, MIGRATIONS.slice(0, 7));
    const add = (name: string, properties: string): void => {
      db.prepare(`INSERT INTO entities (id, type, name, qualified_name, source, properties, created_at, updated_at, last_seen_at) VALUES (?, 'file', ?, ?, 'test', ?, '${at}', '${at}', '${at}')`).run(crypto.randomUUID(), name, name, properties);
    };
    add('a.test.ts', '{"role":"test"}');
    add('b.json', '{"role":"fixture"}');
    add('c.ts', '{"role":"source"}');
    add('demo.ts', '{"role":"example"}');
    add('gate', '{}');
    expect(migrate(db)).toEqual(['008_code_of_the_product', '009_seen_by_the_latest']);
    expect(db.prepare('SELECT name FROM entities WHERE beside_product = 1 ORDER BY name').pluck().all()).toEqual(['a.test.ts', 'b.json', 'demo.ts']);
  });
});
