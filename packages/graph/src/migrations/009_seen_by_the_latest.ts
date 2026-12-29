/**
 * @module migrations/009_seen_by_the_latest
 *
 * No index on when an entity was last seen. A graph holds what the latest
 * analysis found and nothing else, so the answer was the same for every
 * entity, nothing asked, and keeping it had every row and its place in this
 * index written again by every analysis. The column stays, unread: taking it
 * out writes the whole table anew, on the thread that answers.
 *
 * @packageDocumentation
 */

import type { Migration } from './index.js';

export const SEEN_BY_THE_LATEST: Migration = {
  name: '009_seen_by_the_latest',
  statements: ['DROP INDEX IF EXISTS idx_entities_last_seen;'],
};
