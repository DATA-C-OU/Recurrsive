/**
 * @module migrations/006_dependents
 *
 * How many entities depend on each one, kept with the entity, and the
 * entities in the order a listing gives them (the most depended on first,
 * then by type and as they were stored), read from an index: a page costs
 * what it holds, however far in it is.
 *
 * Before, each page counted every relationship of dependence again and, past
 * the entities something depends on, asked of each entity whether anything
 * does. Seen in production on 2026-12-25, on a graph of 288,271 entities: a
 * page 200,000 entities in took 2.5 s, once 16 s, on the thread that answers
 * every other request.
 *
 * The count is kept by triggers on the relationships, so it is right whoever
 * writes them (a snapshot, one relationship, an entity deleted with its
 * relationships, a statement handed to `query`). An entity that depends on
 * another by two kinds counts once. A relationship written again unchanged,
 * as every analysis after the first writes most of them, changes nothing.
 *
 * The trigger that keeps the search index now runs when one of the three
 * texts it indexes changed, where it ran on every update of an entity: a
 * count kept on the entity would otherwise index its name again each time,
 * and an analysis that finds an entity unchanged no longer does either.
 *
 * The kinds of dependence are written out here as they were when this was
 * released (`DEPENDENCE`); a test holds the two together. A change of them
 * is a new migration that replaces the triggers and counts again.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

/** The kinds of relationship by which one entity depends on another. */
const KINDS = `'depends_on', 'imports', 'uses_model'`;

/** How many entities depend on the one a relationship points at: the whole count, for the rare write that moves a relationship. */
const COUNTED = `(SELECT COUNT(DISTINCT r.source_id) FROM relationships r WHERE r.target_id = entities.id AND r.type IN (${KINDS}))`;

export const DEPENDENTS: Migration = {
  name: '006_dependents',
  statements: [
    'DROP TRIGGER IF EXISTS entities_search_update;',
    `
CREATE TRIGGER entities_search_update AFTER UPDATE OF name, qualified_name, description ON entities
WHEN OLD.name IS NOT NEW.name OR OLD.qualified_name IS NOT NEW.qualified_name OR OLD.description IS NOT NEW.description
BEGIN
  INSERT INTO entities_search(entities_search, rowid, name, qualified_name, description)
  VALUES ('delete', OLD.rowid, OLD.name, OLD.qualified_name, COALESCE(OLD.description, ''));
  INSERT INTO entities_search(rowid, name, qualified_name, description)
  VALUES (NEW.rowid, NEW.name, NEW.qualified_name, COALESCE(NEW.description, ''));
END;
    `.trim(),
    'ALTER TABLE entities ADD COLUMN dependents INTEGER NOT NULL DEFAULT 0;',
    `
UPDATE entities SET dependents = d.n
FROM (SELECT r.target_id AS id, COUNT(DISTINCT r.source_id) AS n FROM relationships r WHERE r.type IN (${KINDS}) GROUP BY r.target_id) d
WHERE entities.id = d.id;
    `.trim(),
    // Each index ends with the row's place in the table, which is the order entities were stored in
    'CREATE INDEX idx_entities_listed ON entities(dependents DESC, type);',
    // Those of one type, in the same order; it begins with the type, so it takes the place of the index on the type alone
    'CREATE INDEX idx_entities_listed_of_type ON entities(type, dependents DESC);',
    'DROP INDEX IF EXISTS idx_entities_type;',
    `
CREATE TRIGGER relationships_dependent_added AFTER INSERT ON relationships
WHEN NEW.type IN (${KINDS}) AND NOT EXISTS (
  SELECT 1 FROM relationships r WHERE r.target_id = NEW.target_id AND r.type IN (${KINDS}) AND r.source_id = NEW.source_id AND r.id <> NEW.id)
BEGIN
  UPDATE entities SET dependents = dependents + 1 WHERE id = NEW.target_id;
END;
    `.trim(),
    `
CREATE TRIGGER relationships_dependent_removed AFTER DELETE ON relationships
WHEN OLD.type IN (${KINDS}) AND NOT EXISTS (
  SELECT 1 FROM relationships r WHERE r.target_id = OLD.target_id AND r.type IN (${KINDS}) AND r.source_id = OLD.source_id)
BEGIN
  UPDATE entities SET dependents = dependents - 1 WHERE id = OLD.target_id;
END;
    `.trim(),
    `
CREATE TRIGGER relationships_dependent_moved AFTER UPDATE OF type, source_id, target_id ON relationships
WHEN OLD.type IS NOT NEW.type OR OLD.source_id IS NOT NEW.source_id OR OLD.target_id IS NOT NEW.target_id
BEGIN
  UPDATE entities SET dependents = ${COUNTED} WHERE id IN (OLD.target_id, NEW.target_id);
END;
    `.trim(),
  ],
};
