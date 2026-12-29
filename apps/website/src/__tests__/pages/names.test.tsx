/**
 * One page has one name: the bar, the footer, the documentation's menu and
 * the top of a page of the documentation all have it from the list of pages,
 * so whoever presses a name lands where it said. A name is short enough for a
 * line of a menu.
 */

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { DOCS, PAGES, WRITTEN } from '@/lib/pages';
import { twin } from '@/lib/twins';

const named = new Map<string, string>(PAGES.map((p) => [p.path, p.title]));
/** The links of a part of the site that lead to one of its pages. */
const leading = (part: HTMLElement) => within(part).getAllByRole('link').map((a) => [a.getAttribute('href') ?? '', a.textContent?.trim() ?? ''] as const).filter(([href, words]) => named.has(href) && href !== '/' && words !== 'Get started');

describe('the names of the pages', () => {
  it('are their own, and fit a line of a menu', () => {
    const titles = WRITTEN.map((p) => p.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles.filter((t) => t.length > 16)).toEqual([]);
  });

  it('are what the bar and the footer call them', () => {
    render(<><Navbar /><Footer /></>);
    for (const part of [screen.getByRole('banner'), screen.getByRole('contentinfo')]) {
      const links = leading(part);
      expect(links.length).toBeGreaterThan(4);
      for (const [href, words] of links) expect(words, href).toBe(named.get(href));
    }
  });

  it('stand at the top of each page of the documentation', () => {
    for (const { path, title } of DOCS) expect(twin(path), path).toContain(`\n# ${title}\n`);
  });
});
