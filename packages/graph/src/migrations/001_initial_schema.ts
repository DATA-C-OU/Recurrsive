/**
 * @module migrations/001_initial_schema
 *
 * The first schema of the graph store: the entities and relationships
 * tables, their indexes, and a word index over entities (`entities_fts`)
 * kept by triggers.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

// ---------------------------------------------------------------------------
// SQLite SQL Generators
// ---------------------------------------------------------------------------

/** The statements of the first schema, in order. */
function buildSqliteStatements(): string[] {
  const stmts: string[] = [];

  // Entities table
  stmts.push(`
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  qualified_name TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL,
  source_location TEXT,
  properties TEXT NOT NULL DEFAULT '{}',
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
  `.trim());

  // Relationships table with foreign keys
  stmts.push(`
CREATE TABLE IF NOT EXISTS relationships (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  properties TEXT NOT NULL DEFAULT '{}',
  confidence REAL NOT NULL DEFAULT 1.0,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_id) REFERENCES entities(id) ON DELETE CASCADE,
  FOREIGN KEY (target_id) REFERENCES entities(id) ON DELETE CASCADE
);
  `.trim());

  // Indexes for fast lookups
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(type);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_entities_name ON entities(name);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_entities_qualified_name ON entities(qualified_name);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_entities_source ON entities(source);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_entities_last_seen ON entities(last_seen_at);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_relationships_type ON relationships(type);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_relationships_source_id ON relationships(source_id);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_relationships_target_id ON relationships(target_id);`);
  stmts.push(`CREATE INDEX IF NOT EXISTS idx_relationships_source_target ON relationships(source_id, target_id);`);

  // FTS5 virtual table for full-text search of entities
  stmts.push(`
CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
  id UNINDEXED,
  name,
  qualified_name,
  description,
  type UNINDEXED,
  content='entities',
  content_rowid='rowid',
  tokenize='porter unicode61'
);
  `.trim());

  // Triggers to keep FTS index in sync with entities table
  stmts.push(`
CREATE TRIGGER IF NOT EXISTS entities_fts_insert AFTER INSERT ON entities BEGIN
  INSERT INTO entities_fts(rowid, id, name, qualified_name, description, type)
  VALUES (NEW.rowid, NEW.id, NEW.name, NEW.qualified_name, COALESCE(NEW.description, ''), NEW.type);
END;
  `.trim());

  stmts.push(`
CREATE TRIGGER IF NOT EXISTS entities_fts_update AFTER UPDATE ON entities BEGIN
  INSERT INTO entities_fts(entities_fts, rowid, id, name, qualified_name, description, type)
  VALUES ('delete', OLD.rowid, OLD.id, OLD.name, OLD.qualified_name, COALESCE(OLD.description, ''), OLD.type);
  INSERT INTO entities_fts(rowid, id, name, qualified_name, description, type)
  VALUES (NEW.rowid, NEW.id, NEW.name, NEW.qualified_name, COALESCE(NEW.description, ''), NEW.type);
END;
  `.trim());

  stmts.push(`
CREATE TRIGGER IF NOT EXISTS entities_fts_delete AFTER DELETE ON entities BEGIN
  INSERT INTO entities_fts(entities_fts, rowid, id, name, qualified_name, description, type)
  VALUES ('delete', OLD.rowid, OLD.id, OLD.name, OLD.qualified_name, COALESCE(OLD.description, ''), OLD.type);
END;
  `.trim());

  return stmts;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** The first schema. */
export const INITIAL_SCHEMA: Migration = { name: '001_initial_schema', statements: buildSqliteStatements() };
