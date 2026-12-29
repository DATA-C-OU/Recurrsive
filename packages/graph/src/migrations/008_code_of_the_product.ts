/**
 * @module migrations/008_code_of_the_product
 *
 * Which entities stand beside the product's code: its tests, their fixtures
 * and its examples, by the `role` an analysis gives what it finds in a file.
 * A search names the product's own first where two match equally: a
 * repository's tests are full of helpers called what they test. What was
 * stored before it had a role counts as the product's until the next
 * analysis. It is a column written with the entity (`writeAll`), and in the
 * index a search for a short term reads (`007_entity_text`): one computed
 * from the properties would have every row read, index or not.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

/** The roles of a file that is there for the product's code, and is not it. */
export const BESIDE_THE_PRODUCT: ReadonlySet<unknown> = new Set(['test', 'fixture', 'example']);

export const CODE_OF_THE_PRODUCT: Migration = {
  name: '008_code_of_the_product',
  statements: [
    'ALTER TABLE entities ADD COLUMN beside_product INTEGER NOT NULL DEFAULT 0;',
    `UPDATE entities SET beside_product = 1 WHERE json_extract(properties, '$.role') IN (${[...BESIDE_THE_PRODUCT].map((role) => `'${String(role)}'`).join(', ')});`,
    'DROP INDEX IF EXISTS idx_entities_text;',
    'CREATE INDEX idx_entities_text ON entities(qualified_name, id, name, description, beside_product);',
  ],
};
