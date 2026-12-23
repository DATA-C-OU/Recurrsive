/**
 * @module migrations/004_connections_by_kind
 *
 * An entity's relationships are read by kind, from either end: how many it
 * has of each, a page of one, what lies within reach along some of them.
 * With the kind and the other end in the index beside the entity, these are
 * answered from the index alone; before, each needed the row of every
 * relationship the entity has. The two take the place of three that began
 * with the same column.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

export const CONNECTIONS_BY_KIND: Migration = {
  name: '004_connections_by_kind',
  statements: [
    'CREATE INDEX IF NOT EXISTS idx_relationships_from ON relationships(source_id, type, target_id);',
    'CREATE INDEX IF NOT EXISTS idx_relationships_to ON relationships(target_id, type, source_id);',
    'DROP INDEX IF EXISTS idx_relationships_source_id;',
    'DROP INDEX IF EXISTS idx_relationships_target_id;',
    'DROP INDEX IF EXISTS idx_relationships_source_target;',
  ],
};
