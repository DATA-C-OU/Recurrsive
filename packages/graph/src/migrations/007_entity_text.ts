/**
 * @module migrations/007_entity_text
 *
 * What an entity is called, read from an index alone: a search for a term
 * too short for the trigram index looks through every entity's name,
 * qualified name and description, and read them from the rows, which hold
 * each entity's properties beside them (204 MB read from the disk on a graph
 * of 282,567 entities, 89 MB from this index). It takes the place of the
 * index on the names (`005_entity_names`), whose columns it begins with.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

export const ENTITY_TEXT: Migration = {
  name: '007_entity_text',
  statements: [
    'CREATE INDEX IF NOT EXISTS idx_entities_text ON entities(qualified_name, id, name, description);',
    'DROP INDEX IF EXISTS idx_entities_names;',
  ],
};
