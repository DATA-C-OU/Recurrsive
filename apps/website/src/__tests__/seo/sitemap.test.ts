import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import sitemap from '@/app/sitemap';
import { PRODUCT } from '@/lib/product';
import { changedOn } from '@/lib/changed';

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
      expect(entry.url.startsWith(PRODUCT.site), entry.url).toBe(true);
    }
  });

  it('includes the homepage', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain(PRODUCT.site);
  });

  it('includes /product', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain(`${PRODUCT.site}/product`);
  });

  it('includes documentation routes', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain(`${PRODUCT.site}/docs`);
    expect(urls).toContain(`${PRODUCT.site}/docs/getting-started`);
    expect(urls).toContain(`${PRODUCT.site}/docs/api-reference`);
    expect(urls).toContain(`${PRODUCT.site}/docs/cli-reference`);
    expect(urls).not.toContain(`${PRODUCT.site}/docs/plugin-sdk`);
  });

  it('includes /contact and /changelog', () => {
    const urls = entries.map((e) => e.url);
    expect(urls).toContain(`${PRODUCT.site}/contact`);
    expect(urls).toContain(`${PRODUCT.site}/changelog`);
  });

  it('does not include removed pages', () => {
    const paths = entries.map((e) => e.url.replace(PRODUCT.site, ''));
    for (const removed of ['/pricing', '/cloud', '/marketplace', '/partners', '/about', '/blog']) {
      expect(paths.some((p) => p === removed || p.startsWith(`${removed}/`))).toBe(false);
    }
  });

  it('lists every page there is, and none that is not: CI reads the pages it checks in a browser from here', () => {
    const app = join(__dirname, '../../app');
    const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)page\.tsx$/.test(f)).map((f) => `/${dirname(f)}`.replace(/^\/\.$/, ''));
    // A page that is made for each of many (`[rule]`) stands for all its addresses
    const drawnBy = (path: string) => pages.find((p) => p === path) ?? pages.find((p) => new RegExp(`^${p.replace(/\[[^\]]+\]/g, '[^/]+')}$`).test(path));
    const listed = entries.map((e) => drawnBy(e.url.replace(PRODUCT.site, '')) ?? e.url);
    expect([...new Set(listed)].sort()).toEqual(pages.sort());
  });

  it('claims a day only of a page the record shows changed, never the build\'s, which would be said of every page at every build', () => {
    for (const entry of entries.filter((e) => 'lastModified' in e)) {
      const path = entry.url === PRODUCT.site ? '/' : entry.url.slice(PRODUCT.site.length);
      expect(entry.lastModified, path).toBe(changedOn(path));
      expect(entry.lastModified, path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('homepage has priority 1.0', () => {
    const homepage = entries.find((e) => e.url === PRODUCT.site);
    expect(homepage?.priority).toBe(1.0);
  });
});
