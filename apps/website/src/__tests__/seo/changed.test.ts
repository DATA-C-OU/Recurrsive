/**
 * The record of when each page last changed is of the pages as they are: a
 * page whose words moved while its day did not would say an old day of new
 * words. `scripts/changed.mjs` writes it from the built site; here it is held
 * to the same words, made the same way.
 */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import { CHANGED, changedOn } from '@/lib/changed';
import { PAGES } from '@/lib/pages';
import { structured } from '@/lib/structured';
import { twin } from '@/lib/twins';

/** A page's words as the record hashes them: its twin without the line that says its day (as `scripts/changed.mjs` reads the built one). */
const wordsOf = (path: string): string => twin(path)!.replace(/^(---\n(?:(?!---\n)[^\n]*\n)*?)changed: [^\n]*\n/, '$1');
const hashOf = (words: string): string => createHash('sha256').update(words).digest('hex').slice(0, 16);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

describe('when each page last changed', () => {
  it('is recorded of every page as it says today (after a change: pnpm build && node apps/website/scripts/changed.mjs)', () => {
    const behind = PAGES.filter((p) => CHANGED.pages[p.path]?.hash !== hashOf(wordsOf(p.path))).map((p) => p.path);
    expect(behind, 'pages whose words changed and whose day did not').toEqual([]);
    expect(Object.keys(CHANGED.pages).sort()).toEqual(PAGES.map((p) => p.path).sort());
  });

  it('is a day, never before the record began and never after today', () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(CHANGED.since).toMatch(DAY);
    for (const [path, { on }] of Object.entries(CHANGED.pages)) {
      expect(on, path).toMatch(DAY);
      expect(on >= CHANGED.since && on <= today, `${path}: ${on}`).toBe(true);
    }
  });

  it('is said of a page only where the record shows it: one that is as it was when the record began claims no day, anywhere', () => {
    const entries = sitemap();
    for (const page of PAGES) {
      const on = changedOn(page.path);
      const entry = entries.find((e) => e.url.endsWith(page.path === '/' ? '.com' : page.path))!;
      const said = JSON.stringify(structured(page));
      if (on === undefined) {
        expect(CHANGED.pages[page.path]!.on, page.path).toBe(CHANGED.since);
        expect('lastModified' in entry, page.path).toBe(false);
        expect(said).not.toContain('dateModified');
        expect(twin(page.path)).not.toMatch(/^changed: /m);
      } else {
        // The same day to a search engine, to an assistant and in the twin
        expect(entry.lastModified, page.path).toBe(on);
        expect(said).toContain(`"dateModified":"${on}"`);
        expect(twin(page.path)).toContain(`\nchanged: ${on}\n---\n`);
      }
    }
  });
});
