import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import sitemap from '@/app/sitemap';

describe('Sitemap', () => {
  const entries = sitemap();

  it('returns an array', () => {
    expect(Array.isArray(entries)).toBe(true);
  });

  it('returns a non-empty array of URL entries', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it('uses the correct base URL for all entries', () => {
    for (const entry of entries) {
      expect(entry.url).toMatch(/^https:\/\/recurrsive\.com/);
    }
  });

  it('includes the homepage', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://recurrsive.com');
  });

  it('includes /product', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://recurrsive.com/product');
  });

  it('includes documentation routes', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://recurrsive.com/docs');
    expect(urls).toContain('https://recurrsive.com/docs/getting-started');
    expect(urls).toContain('https://recurrsive.com/docs/api-reference');
    expect(urls).toContain('https://recurrsive.com/docs/cli-reference');
    expect(urls).not.toContain('https://recurrsive.com/docs/plugin-sdk');
  });

  it('includes /contact and /changelog', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain('https://recurrsive.com/contact');
    expect(urls).toContain('https://recurrsive.com/changelog');
  });

  it('does not include removed pages', () => {
    const paths = entries.map((e) => e.url.replace('https://recurrsive.com', ''));
    for (const removed of ['/pricing', '/cloud', '/marketplace', '/partners', '/about', '/blog']) {
      expect(paths.some((p) => p === removed || p.startsWith(`${removed}/`))).toBe(false);
    }
  });

  it('lists every page there is, and none that is not: CI reads the pages it checks in a browser from here', () => {
    const app = join(__dirname, '../../app');
    const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)page\.tsx$/.test(f)).map((f) => `/${dirname(f)}`.replace(/^\/\.$/, ''));
    // A page that is made for each of many (`[rule]`) stands for all its addresses
    const drawnBy = (path: string) => pages.find((p) => p === path) ?? pages.find((p) => new RegExp(`^${p.replace(/\[[^\]]+\]/g, '[^/]+')}$`).test(path));
    const listed = entries.map((e) => drawnBy(e.url.replace('https://recurrsive.com', '')) ?? e.url);
    expect([...new Set(listed)].sort()).toEqual(pages.sort());
  });

  it('claims no day a page changed: the only one at hand is the build\'s, and it would be said of every page at every build', () => {
    expect(entries.filter((entry) => 'lastModified' in entry)).toEqual([]);
  });

  it('homepage has priority 1.0', () => {
    const homepage = entries.find((e) => e.url === 'https://recurrsive.com');
    expect(homepage?.priority).toBe(1.0);
  });
});
