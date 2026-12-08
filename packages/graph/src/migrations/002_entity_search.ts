/**
 * @module migrations/002_entity_search
 *
 * The search index over entities: an FTS5 table on trigrams, so a term is
 * found anywhere inside a name (`analysis` finds `runAnalysis`), whatever
 * its case. Search reads this index from now on; the word index of the
 * first schema (`entities_fts`, Porter stemming) saw an identifier as one
 * word and found only those that began with the term.
 *
 * This migration only adds: the word index and its triggers stay, still
 * kept current, so the release before this one can run on a graph this one
 * has opened. Removing them is `003_drop_word_index`, a release after
 * nothing reads them.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

/** The trigram index, the triggers that keep it, and its first fill from the entities already stored. */
export const ENTITY_SEARCH: Migration = {
  name: '002_entity_search',
  statements: [
    `
CREATE VIRTUAL TABLE entities_search USING fts5(
  name,
  qualified_name,
  description,
  content='entities',
  content_rowid='rowid',
  tokenize='trigram'
);
    `.trim(),
    `
CREATE TRIGGER entities_search_insert AFTER INSERT ON entities BEGIN
  INSERT INTO entities_search(rowid, name, qualified_name, description)
  VALUES (NEW.rowid, NEW.name, NEW.qualified_name, COALESCE(NEW.description, ''));
END;
    `.trim(),
    `
CREATE TRIGGER entities_search_update AFTER UPDATE ON entities BEGIN
  INSERT INTO entities_search(entities_search, rowid, name, qualified_name, description)
  VALUES ('delete', OLD.rowid, OLD.name, OLD.qualified_name, COALESCE(OLD.description, ''));
  INSERT INTO entities_search(rowid, name, qualified_name, description)
  VALUES (NEW.rowid, NEW.name, NEW.qualified_name, COALESCE(NEW.description, ''));
END;
    `.trim(),
    `
CREATE TRIGGER entities_search_delete AFTER DELETE ON entities BEGIN
  INSERT INTO entities_search(entities_search, rowid, name, qualified_name, description)
  VALUES ('delete', OLD.rowid, OLD.name, OLD.qualified_name, COALESCE(OLD.description, ''));
END;
    `.trim(),
    `INSERT INTO entities_search(entities_search) VALUES ('rebuild');`,
  ],
};
