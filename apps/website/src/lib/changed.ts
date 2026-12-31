/**
 * The day a page last changed, as the record kept with the site has it
 * (`data/changed.json`, written by `scripts/changed.mjs`). The record holds a
 * hash of what each page says and the day that hash last moved, so a day is
 * of the page's own words and never the build's: a search engine told that
 * every page changed at every build stops believing any of it.
 *
 * The record began on a day (`since`). A page that is as it was that day has
 * no day to give: nothing says when it last changed before the record began.
 */

import record from '@/data/changed.json';

/** The record: when it began, and of each page the hash of its words and the day that hash was first seen. */
export interface ChangedRecord {
  since: string;
  pages: Record<string, { hash: string; on: string }>;
}

export const CHANGED: ChangedRecord = record;

/** The day a page last changed (`2027-01-14`); nothing for one that is as it was when the record began, or that the record does not have. */
export function changedOn(path: string): string | undefined {
  const page = CHANGED.pages[path];
  return page && page.on > CHANGED.since ? page.on : undefined;
}
