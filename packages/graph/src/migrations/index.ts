/**
 * @module migrations
 *
 * The graph store's schema, as an ordered list of migrations and the one
 * way they are applied: each once, in order, in a transaction of its own
 * (a migration is applied whole or not at all), recorded by name in
 * `schema_migrations`. A graph file written by any earlier release is
 * brought up to date when it is opened; a migration already recorded is
 * never run again.
 *
 * Migrations are append-only: a released one is not edited, a change is a
 * new one. One that removes something an earlier release reads comes a
 * release after the code stopped reading it.
 *
 * @packageDocumentation
 */

import type Database from 'better-sqlite3';
import { INITIAL_SCHEMA } from './001_initial_schema.js';
import { ENTITY_SEARCH } from './002_entity_search.js';
import { DROP_WORD_INDEX } from './003_drop_word_index.js';
import { CONNECTIONS_BY_KIND } from './004_connections_by_kind.js';
import { ENTITY_NAMES } from './005_entity_names.js';
import { DEPENDENTS } from './006_dependents.js';
import { ENTITY_TEXT } from './007_entity_text.js';
import { CODE_OF_THE_PRODUCT } from './008_code_of_the_product.js';
import { SEEN_BY_THE_LATEST } from './009_seen_by_the_latest.js';

/** One step of the schema: a name it is recorded under, and its statements in order. */
export interface Migration {
  name: string;
  statements: readonly string[];
}

/** Every migration, in the order they are applied. */
export const MIGRATIONS: readonly Migration[] = [INITIAL_SCHEMA, ENTITY_SEARCH, DROP_WORD_INDEX, CONNECTIONS_BY_KIND, ENTITY_NAMES, DEPENDENTS, ENTITY_TEXT, CODE_OF_THE_PRODUCT, SEEN_BY_THE_LATEST];

const RECORD = 'schema_migrations';
const RECORD_TABLE = `
CREATE TABLE IF NOT EXISTS ${RECORD} (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`.trim();

/**
 * The record of what was applied. Earlier releases kept it under a name
 * that carried the product's: the same record, so it is given its name and
 * nothing in it is applied again.
 */
function openRecord(db: Database.Database): void {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%\\_migrations' ESCAPE '\\'");
  db.transaction(() => {
    const found = (tables.all() as Array<{ name: string }>).map((t) => t.name);
    if (found[0] !== undefined && !found.includes(RECORD)) db.exec(`ALTER TABLE "${found[0]}" RENAME TO ${RECORD}`);
    db.exec(RECORD_TABLE);
  }).immediate();
}

/**
 * Bring a graph database up to date: apply the migrations it has not
 * recorded, in order.
 *
 * @param db - The open database.
 * @param migrations - The migrations to hold it to (default: all of them).
 * @returns The names applied by this call (none when it was up to date).
 * @throws If a statement fails: that migration is rolled back whole, the ones before it stay applied.
 */
export function migrate(db: Database.Database, migrations: readonly Migration[] = MIGRATIONS): string[] {
  openRecord(db);
  const recorded = db.prepare(`SELECT 1 FROM ${RECORD} WHERE name = ?`);
  const record = db.prepare(`INSERT INTO ${RECORD} (name) VALUES (?)`);
  const applied: string[] = [];
  for (const migration of migrations) {
    if (recorded.get(migration.name)) continue;
    // The write lock first, then the check again: another process opening the same file may have applied it meanwhile
    const ran = db.transaction((): boolean => {
      if (recorded.get(migration.name)) return false;
      for (const sql of migration.statements) db.exec(sql);
      record.run(migration.name);
      return true;
    }).immediate();
    if (ran) applied.push(migration.name);
  }
  return applied;
}
