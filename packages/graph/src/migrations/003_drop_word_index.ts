/**
 * @module migrations/003_drop_word_index
 *
 * The contract step of the move to the trigram search index: the word index
 * of the first schema (`entities_fts`) and the triggers that kept it are
 * removed. Nothing has read them since `002_entity_search`, a release
 * earlier (search reads `entities_search`), and that release ran in
 * production on every stored graph before this one was written. The index
 * held nothing of its own: it was derived from `entities`, which stays.
 *
 * A build from before `002_entity_search` cannot search a graph this
 * migration has run on. The build before this one can.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

/** The word index and its triggers, removed. */
export const DROP_WORD_INDEX: Migration = {
  name: '003_drop_word_index',
  statements: [
    'DROP TRIGGER IF EXISTS entities_fts_insert;',
    'DROP TRIGGER IF EXISTS entities_fts_update;',
    'DROP TRIGGER IF EXISTS entities_fts_delete;',
    // recurrsive-ignore data.destructive-migration -- the contract step of an expand/contract: the index was derived from `entities`, and nothing has read it since 002, a release earlier
    'DROP TABLE IF EXISTS entities_fts;',
  ],
};
