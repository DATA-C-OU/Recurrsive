/**
 * The site's address: written in one place, and what the sitemap, the
 * robots file, the canonical links and the social preview all say; `www.`
 * is sent to it.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import nextConfig from '../../../next.config';
import { SITE_HOST, SITE_URL } from '@/lib/site';
import { metadata as layoutMetadata } from '@/app/layout';
import { metadata as homeMetadata } from '@/app/page';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';

// The layout's fonts are fetched when the site is built: not part of what is tested here
vi.mock('next/font/google', () => ({ Inter: () => ({ variable: 'inter' }), JetBrains_Mono: () => ({ variable: 'mono' }) }));

const SRC = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.(tsx?|json)$/.test(entry.name) ? [path] : [];
  });
}

describe('the site\'s address', () => {
  it('is recurrsive.com, over https', () => {
    expect(SITE_HOST).toBe('recurrsive.com');
    expect(SITE_URL).toBe('https://recurrsive.com');
  });

  it('is written in one file: no other source names an address of the site', () => {
    const named = sources(SRC)
      .filter((file) => relative(SRC, file) !== join('lib', 'site.ts'))
      .flatMap((file) => readFileSync(file, 'utf8').split('\n')
        .map((line, i) => ({ line, at: `${relative(SRC, file)}:${i + 1}` }))
        // The site under any top-level domain, with or without a subdomain; an example host in the docs is not the site
        .filter(({ line }) => /https?:\/\/(?:[a-z0-9-]+\.)*recurrsive\.(?!example\b)[a-z]{2,}/i.test(line))
        .map(({ line, at }) => `${at}: ${line.trim().slice(0, 100)}`));
    expect(named, 'read SITE_URL from @/lib/site').toEqual([]);
  });

  it('is what the sitemap, the robots file, the canonical links and the social preview say', () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.every((url) => url === SITE_URL || url.startsWith(`${SITE_URL}/`))).toBe(true);
    expect(robots().sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    expect(String(layoutMetadata.metadataBase)).toBe(`${SITE_URL}/`);
    // Relative to each page: /product names https://recurrsive.com/product, whatever host served it
    expect(layoutMetadata.alternates).toEqual({ canonical: './' });
    // The preview's address and its picture are read against the same base
    expect(homeMetadata.openGraph).toMatchObject({ url: '/', images: [{ url: '/preview/index.png' }] });
  });

  it('sends www. to the apex, keeping the path', async () => {
    expect(await nextConfig.redirects!()).toEqual([
      { source: '/:path*', has: [{ type: 'host', value: 'www.recurrsive.com' }], destination: 'https://recurrsive.com/:path*', permanent: true },
    ]);
  });
});
