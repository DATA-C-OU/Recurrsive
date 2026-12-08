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
    expect(MIGRATIONS.map((m) => m.name)).toEqual(['001_initial_schema', '002_entity_search']);
    expect(new Set(MIGRATIONS.map((m) => m.name)).size).toBe(MIGRATIONS.length);
    expect(migrate(db)).toEqual(['001_initial_schema', '002_entity_search']);
    expect(recorded()).toEqual(['001_initial_schema', '002_entity_search']);
    expect(objects('table')).toEqual(expect.arrayContaining(['entities', 'relationships', 'recurrsive_migrations', 'entities_fts', 'entities_search']));
    expect(objects('index')).toEqual(expect.arrayContaining(['idx_entities_type', 'idx_relationships_source_id', 'idx_relationships_target_id']));
    expect(objects('trigger')).toEqual([
      'entities_fts_delete', 'entities_fts_insert', 'entities_fts_update',
      'entities_search_delete', 'entities_search_insert', 'entities_search_update',
    ]);
  });

  it('applies nothing to a database that is up to date', () => {
    migrate(db);
    addEntity('runAnalysis');
    expect(migrate(db)).toEqual([]);
    expect(recorded()).toEqual(['001_initial_schema', '002_entity_search']);
    expect(db.prepare('SELECT COUNT(*) AS n FROM entities').get()).toEqual({ n: 1 });
  });

  it('applies only what a database written by an earlier release lacks', () => {
    expect(migrate(db, [MIGRATIONS[0]!])).toEqual(['001_initial_schema']);
    expect(objects('table')).not.toContain('entities_search');
    expect(migrate(db)).toEqual(['002_entity_search']);
  });

  it('applies a migration whole or not at all, and keeps the ones before it', () => {
    const broken: Migration = { name: '900_broken', statements: ['CREATE TABLE half_made (id TEXT);', 'CREATE TABLE half_made (id TEXT);'] };
    const after: Migration = { name: '901_after', statements: ['CREATE TABLE never_reached (id TEXT);'] };
    expect(() => migrate(db, [...MIGRATIONS, broken, after])).toThrow(/half_made/);
    expect(recorded()).toEqual(['001_initial_schema', '002_entity_search']);
    expect(objects('table')).not.toContain('half_made');
    expect(objects('table')).not.toContain('never_reached');
  });

  it('is applied once when two connections open the same new file', () => {
    const other = new Database(file);
    try {
      expect([...migrate(db), ...migrate(other)]).toEqual(['001_initial_schema', '002_entity_search']);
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

  it('leaves the word index in place and current, so the release before can still run on the graph', () => {
    expect(migrate(db)).toEqual(['002_entity_search']);
    addEntity('analysisLater');
    const words = db.prepare(`SELECT e.name FROM entities_fts f JOIN entities e ON e.id = f.id WHERE entities_fts MATCH '"analysis"*' ORDER BY e.name`).all();
    expect(words).toEqual([{ name: 'analysisLater' }, { name: 'analysisOf' }]);
    db.exec(`INSERT INTO entities_fts(entities_fts) VALUES ('integrity-check')`);
  });
});
