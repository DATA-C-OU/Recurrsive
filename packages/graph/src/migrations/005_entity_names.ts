/**
 * @module migrations/005_entity_names
 *
 * The entities in the order of their qualified names, each with its id, read
 * from the index alone: how a page of a large kind of connections is found
 * without reading every entity of it (`connectionPage`). It takes the place
 * of the index on the qualified name, which it begins with.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

export const ENTITY_NAMES: Migration = {
  name: '005_entity_names',
  statements: [
    'CREATE INDEX IF NOT EXISTS idx_entities_names ON entities(qualified_name, id);',
    'DROP INDEX IF EXISTS idx_entities_qualified_name;',
  ],
};
