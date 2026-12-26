/**
 * A text is cut short only where that was decided. Read in production on
 * a phone, 2026-12-25: a place cut where its row ended ("litellm/caching/
 * caching_han…") named neither the file nor the line, and a project's
 * address lost the repository's own name. A page wraps what it shows; where
 * it cuts instead, the place is on this list with why, and a new cut is
 * refused until it is too.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? files(path) : name.endsWith('.tsx') ? [path] : [];
  });
}

/** What cuts a text: one row with an ellipsis, or a number of rows. */
const CUTS = /\b(?:truncate|line-clamp-\d+|text-ellipsis)\b/;

/** Where a text is cut, by a text of the line that cuts it, and why it may be. */
const DECIDED: ReadonlyArray<{ file: string; text: string; why: string }> = [
  { file: 'components/sidebar.tsx', text: 'title={section.label}', why: 'a section of the navigation, in a rail of fixed width: its title holds the whole' },
  { file: 'components/sidebar.tsx', text: '<span className="truncate">{label}</span>', why: 'a page of the navigation, in a rail of fixed width; the labels are a word or two' },
  { file: 'components/views/analytics.tsx', text: '{humanize(e.name)}', why: 'a category beside its bar: a word or two, in a column the bars line up on' },
  { file: 'components/header.tsx', text: 'max-w-[min(18rem,100%)]', why: 'the project chosen, in a select: the browser shortens what is chosen and lists each whole' },
  { file: 'app/projects/[project]/findings/page.tsx', text: 'line-clamp-2 break-words text-sm text-ink after:absolute', why: 'what is wrong, two rows of it in a list of many: whole on the finding\'s own page, which the row opens' },
  { file: 'components/search-result.tsx', text: '<Inline text={why} />', why: 'the text a result was found by: an excerpt of a description, one row of it' },
  { file: 'components/command-palette.tsx', text: '{text}', why: 'a command of the palette: a few words, one row each' },
  { file: 'components/cases.tsx', text: '{line}</code>', why: 'a line of code as a preview of what the row opens: the code is whole when open' },
  { file: 'components/cases.tsx', text: '{otherwise}', why: 'what stands in for that line where no code was kept: one row, the whole when open' },
  { file: 'components/cases.tsx', text: '{step.text}', why: 'the line of code at a step of the way: a preview, the place beside it opens the file' },
  { file: 'app/ask/page.tsx', text: '{c.title}', why: 'a conversation in the list of a person\'s own: its first question, whole once it is open' },
  { file: 'components/ask/panel.tsx', text: 'title={title ?? undefined}', why: 'what the panel is about, in one row of fixed width: the first question is whole under it' },
  { file: 'components/ask/home.tsx', text: 'max-w-52', why: 'the project chosen, in a select: the browser shortens what is chosen and lists each whole' },
  { file: 'app/projects/[project]/opportunities/page.tsx', text: '{o.title}', why: 'a title in a list of rows of one height: two rows hold every title the rules write today' },
];

describe('a text cut short', () => {
  const cuts = files(SRC).flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (CUTS.test(line) && /className/.test(line) ? [{ file: relative(SRC, file), line, at: i + 1 }] : [])));

  it('is cut only where that was decided, with why', () => {
    const undecided = cuts.filter((cut) => !DECIDED.some((d) => d.file === cut.file && cut.line.includes(d.text))).map((cut) => `${cut.file}:${cut.at}`);
    expect(undecided).toEqual([]);
  });

  it('every decision on the list still names a cut (a stale entry would excuse the next one)', () => {
    const stale = DECIDED.filter((d) => !cuts.some((cut) => cut.file === d.file && cut.line.includes(d.text))).map((d) => `${d.file}: ${d.text}`);
    expect(stale).toEqual([]);
    expect(new Set(DECIDED.map((d) => `${d.file}|${d.text}`)).size).toBe(DECIDED.length);
  });

  it('is never a place, an address or a qualified name', () => {
    const named = cuts.filter((cut) => /first_place|\.place\b|repository|qualified_name|PlaceText|\.file\b/.test(cut.line)).map((cut) => `${cut.file}:${cut.at}`);
    expect(named).toEqual([]);
  });
});
