/**
 * Finding something on the site. What there is to find is the site's pages
 * and their parts (`searchIndex`, lib/twins.ts), so the list is complete
 * without anyone keeping it. How well each answers is MiniSearch's to say
 * (BM25, whole words before beginnings, a letter or two mistyped); what is
 * this site's is which words count for more.
 */

import MiniSearch from 'minisearch';

/** Something a search can lead to. */
export interface Entry {
  /** Its address on the site. */
  at: string;
  /** The page it is on. */
  page: string;
  title: string;
  words: string;
}

/** An entry that was found, with the words around the first thing asked for, and which of its words answered. */
export interface Found extends Entry { around: string; met: readonly string[] }

/** Finds what answers, the best first. */
export type Search = (asked: string) => Found[];

/** As many as a person looks through. */
const MOST_FOUND = 20;
/** Characters shown around what was found. */
const AROUND = 120;
/** A word is taken for one mistyped from this length: a shorter one is too near to others. */
const MISTYPED_FROM = 5;

/** The words a question is put with, which say nothing of what is asked for. */
const ASIDE: ReadonlySet<string> = new Set('a an and any are be can do does for from how i in is it my of on or the there this to we what when where which who why with you your'.split(' '));

/**
 * How much one part of a page counts, by how many parts the page has: of
 * the hundred and more of a reference, one that mentions a word says less
 * than a chapter of a guide that does.
 */
const amongParts = (parts: number): number => 1 / (1 + Math.log10(parts));

/** What an entry that has the very text asked for counts for, against one that has its words apart: an option, an address or an id is looked for whole. */
const WHOLE = 4;

/** Of the pages listed on one page, which are alike, so many stand first; the others come after what else was found. */
const ALIKE_FIRST = 2;

/** What was found with no such pages filling the first places alone, each otherwise in its order. The parts of one page are not alike: they stand as they are. */
function spread(found: readonly Found[]): Found[] {
  const before = new Map<string, number>();
  const isFirst = found.map(({ at, page }) => {
    if (at.includes('#')) return true;
    const nth = (before.get(page) ?? 0) + 1;
    before.set(page, nth);
    return nth <= ALIKE_FIRST;
  });
  return [...found.filter((_, i) => isFirst[i]), ...found.filter((_, i) => !isFirst[i])];
}

/** The words of an entry around the first of those that were found in it; its opening words when it is only called so. */
function around(entry: Entry, found: readonly string[]): string {
  const text = entry.words.toLowerCase();
  const first = found.map((word) => text.indexOf(word)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const from = first < AROUND / 2 ? 0 : entry.words.indexOf(' ', first - AROUND / 2) + 1;
  const cut = entry.words.slice(from, from + AROUND);
  const end = from + AROUND < entry.words.length ? `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[.,:;]+$/, '')}…` : cut;
  return `${from > 0 ? '…' : ''}${end}`;
}

/** A search over these entries. Every word asked for has to be there; where no entry has them all, those with some of them answer. */
export function searchOf(entries: readonly Entry[]): Search {
  const index = new MiniSearch({
    idField: 'at',
    fields: ['title', 'page', 'words'],
    processTerm: (term) => (ASIDE.has(term.toLowerCase()) ? null : term.toLowerCase()),
    searchOptions: {
      // What is called so comes before what mentions it
      boost: { title: 6, page: 2 },
      prefix: true,
      fuzzy: (word) => (word.length >= MISTYPED_FROM ? 0.2 : false),
      weights: { prefix: 0.4, fuzzy: 0.2 },
    },
  });
  index.addAll(entries);
  const parts = new Map<string, number>();
  for (const { page } of entries) parts.set(page, (parts.get(page) ?? 0) + 1);
  const byAddress = new Map(entries.map((e) => [e.at, { entry: e, text: `${e.title}\n${e.words}`.toLowerCase(), weight: amongParts(parts.get(e.page) ?? 1) }]));
  return (asked) => {
    const whole = asked.trim().toLowerCase();
    const boostDocument = (at: string): number => {
      const entry = byAddress.get(at);
      return entry ? entry.weight * (entry.text.includes(whole) ? WHOLE : 1) : 1;
    };
    const all = index.search(asked, { combineWith: 'AND', boostDocument });
    return spread((all.length > 0 ? all : index.search(asked, { boostDocument })).slice(0, MOST_FOUND).flatMap((hit) => {
      const found = byAddress.get(String(hit.id));
      return found ? [{ ...found.entry, around: around(found.entry, hit.terms), met: hit.terms }] : [];
    }));
  };
}
