/**
 * The site's address, which is the product's (core's product.ts, whose test
 * refuses it written anywhere else): what the sitemap, the robots file, the
 * canonical links and the social preview all say; `www.` is sent to it.
 */

import { describe, it, expect, vi } from 'vitest';
import nextConfig from '../../../next.config';
import { metadata as layoutMetadata } from '@/app/layout';
import { metadata as homeMetadata } from '@/app/page';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { PRODUCT } from '@/lib/product';

// The layout's fonts are fetched when the site is built: not part of what is tested here
vi.mock('next/font/google', () => ({ Inter: () => ({ variable: 'inter' }), JetBrains_Mono: () => ({ variable: 'mono' }) }));

describe('the site\'s address', () => {
  it('is what the sitemap, the robots file, the canonical links and the social preview say', () => {
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.every((url) => url === PRODUCT.site || url.startsWith(`${PRODUCT.site}/`))).toBe(true);
    expect(robots().sitemap).toBe(`${PRODUCT.site}/sitemap.xml`);
    expect(String(layoutMetadata.metadataBase)).toBe(`${PRODUCT.site}/`);
    // Relative to each page: /product names https://<domain>/product, whatever host served it
    expect(layoutMetadata.alternates).toEqual({ canonical: './' });
    // The preview's address and its picture are read against the same base
    expect(homeMetadata.openGraph).toMatchObject({ url: '/', images: [{ url: '/preview/index.png' }] });
  });

  it('sends www. to the apex, keeping the path', async () => {
    expect(await nextConfig.redirects!()).toEqual([
      { source: '/:path*', has: [{ type: 'host', value: `www.${PRODUCT.domain}` }], destination: `${PRODUCT.site}/:path*`, permanent: true },
    ]);
  });
});
