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
const ALL = ['001_initial_schema', '002_entity_search', '003_drop_word_index', '004_connections_by_kind', '005_entity_names'];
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
    // One search index, kept by its triggers; the word index of the first schema is gone
    expect(objects('trigger')).toEqual(['entities_search_delete', 'entities_search_insert', 'entities_search_update']);
    expect(objects('table').filter((t) => t.startsWith('entities_fts'))).toEqual([]);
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
    expect(objects('index').filter((i) => i.startsWith('idx_entities') && i.includes('name'))).toEqual(['idx_entities_name', 'idx_entities_names']);
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT id FROM entities ORDER BY qualified_name, id LIMIT 10').all() as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail)).toEqual(['SCAN entities USING COVERING INDEX idx_entities_names']);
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
    await client.deleteEntity(first!.id);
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
