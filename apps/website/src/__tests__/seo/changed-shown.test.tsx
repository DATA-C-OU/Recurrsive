/**
 * A page that changed since the record began says the day, the same one, in
 * every place a day is read: the sitemap, its structured data, its Markdown
 * twin and under what it says. The record here is one made for the test.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';

vi.mock('@/data/changed.json', () => ({
  default: {
    since: '2026-12-31',
    pages: {
      '/docs/limits': { hash: 'a', on: '2027-01-14' },
      '/docs/architecture': { hash: 'b', on: '2026-12-31' },
    },
  },
}));

const { default: sitemap } = await import('@/app/sitemap');
const { changedOn } = await import('@/lib/changed');
const { pageAt } = await import('@/lib/pages');
const { structured } = await import('@/lib/structured');
const { twin } = await import('@/lib/twins');
const { DocPage } = await import('@/components/DocPage');

// What was drawn is taken down before the page it was drawn in is
afterEach(cleanup);

describe('a page that changed says when', () => {
  it('the day its words last moved, and nothing for one as it was when the record began', () => {
    expect(changedOn('/docs/limits')).toBe('2027-01-14');
    expect(changedOn('/docs/architecture')).toBeUndefined();
    expect(changedOn('/docs/no-such-page')).toBeUndefined();
  });

  it('in the sitemap, the structured data and the twin, and the twin\'s words do not hold it', () => {
    const entries = sitemap();
    expect(entries.find((e) => e.url.endsWith('/docs/limits'))!.lastModified).toBe('2027-01-14');
    expect(entries.filter((e) => 'lastModified' in e)).toHaveLength(1);
    expect(JSON.stringify(structured(pageAt('/docs/limits')))).toContain('"dateModified":"2027-01-14"');
    expect(twin('/docs/limits')).toContain('\nchanged: 2027-01-14\n---\n');
    // The day is one line before the words, and the line under the page is no part of them: the day never changes what it is the day of
    const words = twin('/docs/limits')!.replace('changed: 2027-01-14\n', '');
    expect(words).not.toContain('2027-01-14');
    expect(words).not.toContain('Last changed');
  });

  it('under what it says, as a date a person reads and a machine too', () => {
    const { container } = render(<DocPage page={pageAt('/docs/limits')} intro={<p>What it is.</p>}><section><h2>One part</h2><p>Said.</p></section></DocPage>);
    const day = within(container).getByText('14 January 2027');
    expect(day.tagName).toBe('TIME');
    expect(day).toHaveAttribute('datetime', '2027-01-14');
    expect(day.parentElement).toHaveTextContent('Last changed 14 January 2027');
  });

  it('says nothing under a page that is as it was', () => {
    const { container } = render(<DocPage page={pageAt('/docs/architecture')} intro={<p>What it is.</p>}><section><h2>One part</h2><p>Said.</p></section></DocPage>);
    expect(within(container).queryByText(/Last changed/)).toBeNull();
  });
});
