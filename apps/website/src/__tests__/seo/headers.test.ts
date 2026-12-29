/**
 * The headers every page of the site is served with: what the browser may
 * load and where it may send things, and that it comes back over https.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import nextConfig, { BUILD_COMMIT_HEADER, buildCommit, CONTENT_SECURITY_POLICY, PAGES } from '../../../next.config';
import { PRODUCT } from '@/lib/product';

const SRC = join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.(css|tsx?)$/.test(entry.name) ? [path] : [];
  });
}

describe('the site\'s headers', () => {
  it('every page carries the policy and the other security headers', async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === '/(.*)' && !r.has)!;
    const headers = Object.fromEntries(all.headers.map((h) => [h.key, h.value]));
    expect(headers['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });

  it('every response says which commit the site was built from, when the build recorded one', async () => {
    const sha = '0a76f77e9fb4f661acd511df4ab7530f3874a97e';
    const before = process.env[PRODUCT.setting('BUILD_COMMIT')];
    const commitHeader = async () => (await nextConfig.headers!()).find((r) => r.source === '/(.*)' && !r.has)!.headers.find((h) => h.key === BUILD_COMMIT_HEADER)?.value;
    try {
      process.env[PRODUCT.setting('BUILD_COMMIT')] = sha;
      expect(await commitHeader()).toBe(sha);
      // Nothing recorded, or something that is not a commit: no header, never an empty or invented one
      delete process.env[PRODUCT.setting('BUILD_COMMIT')];
      expect(await commitHeader()).toBeUndefined();
      process.env[PRODUCT.setting('BUILD_COMMIT')] = 'main';
      expect(await commitHeader()).toBeUndefined();
    } finally {
      if (before === undefined) delete process.env[PRODUCT.setting('BUILD_COMMIT')];
      else process.env[PRODUCT.setting('BUILD_COMMIT')] = before;
    }
    expect(buildCommit({ [PRODUCT.setting('BUILD_COMMIT')]: sha.slice(0, 7) })).toBe(sha.slice(0, 7));
  });

  it('the policy keeps everything on this origin, with no plugins, framing or form posted elsewhere', () => {
    const directives = Object.fromEntries(CONTENT_SECURITY_POLICY.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1).join(' ')]));
    expect(directives).toEqual({
      'default-src': "'self'",
      'script-src': "'self' 'unsafe-inline'",
      'style-src': "'self' 'unsafe-inline'",
      'img-src': "'self' data:",
      'font-src': "'self'",
      'connect-src': "'self'",
      'object-src': "'none'",
      'base-uri': "'self'",
      'form-action': "'self'",
      'frame-ancestors': "'none'",
    });
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe-eval');
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
  });

  it('says of every page that it is Markdown for whoever asks, and leaves how long it is kept, and that nothing may alter it, to where the answer leaves', async () => {
    const rules = await nextConfig.headers!();
    // A directive said here reaches Next's own compression, which heeds `no-transform` as a CDN does: every page went out
    // whole until 2026-12-29. packages/pages/unaltered.ts adds it as the head is written; the browser check weighs what comes
    expect(rules.flatMap((r) => r.headers).filter((h) => h.key.toLowerCase() === 'cache-control')).toEqual([]);
    const pages = rules.find((r) => r.source === PAGES)!;
    expect(pages.headers).toEqual([{ key: 'Vary', value: 'Accept' }]);
    // Pages are the paths without a file extension, outside Next's own assets
    const page = new RegExp(`^${PAGES}$`);
    for (const path of ['/', '/product', '/docs', '/docs/getting-started', '/changelog', '/contact']) expect(page.test(path), path).toBe(true);
    for (const path of ['/_next/static/chunks/app.js', '/_next/image', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/og.png']) expect(page.test(path), path).toBe(false);
  });

  it('says to come back over https only when the request was https, and for this host alone', async () => {
    const rules = await nextConfig.headers!();
    const secure = rules.find((r) => r.has)!;
    expect(secure.has).toEqual([{ type: 'header', key: 'x-forwarded-proto', value: 'https' }]);
    expect(secure.headers).toEqual([{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]);
  });

  it('the pages load nothing from another origin: no stylesheet, font, script, image or frame (a link to click is not a load)', () => {
    const loads: string[] = [];
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      const found = file.endsWith('.css')
        ? text.match(/(@import\s+(url\()?['"]?|url\(['"]?)https?:\/\/[^'")\s]+/g)
        : text.match(/<(link|script|img|iframe|video|audio|source)\b[^>]*\b(src|href)=["'{`]+https?:\/\/[^"'`}\s]+/g);
      for (const hit of found ?? []) loads.push(`${file.slice(SRC.length + 1)}: ${hit}`);
    }
    expect(loads).toEqual([]);
    // The fonts are the site's own
    expect(readFileSync(join(SRC, 'app/layout.tsx'), 'utf8')).toMatch(/from 'next\/font\/google'/);
  });
});
