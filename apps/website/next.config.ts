import type { NextConfig } from 'next';
import { SITE_HOST, SITE_URL } from './src/lib/site';

/**
 * The site is static pages with no sign-in, no cookies and nothing a visitor
 * types reaching a page, and it loads nothing from another origin. The policy
 * says so to the browser: scripts, styles, images, fonts and requests from
 * this origin only, no plugins, no framing, no form posted elsewhere. Inline
 * scripts and styles stay allowed: a prerendered page cannot carry a
 * per-response nonce, and Next.js writes the page's data inline.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // React's development build evaluates strings to rebuild stack traces; production does not
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** The header every response carries when the build recorded its commit. */
export const BUILD_COMMIT_HEADER = 'x-recurrsive-commit';

/** The commit this site was built from (`RECURRSIVE_BUILD_COMMIT`, from the image's `GIT_SHA` build argument), or null. */
export function buildCommit(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const commit = env['RECURRSIVE_BUILD_COMMIT']?.trim() ?? '';
  return /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
}

/** Every page of the site: a path without a file extension, outside Next's own assets. */
export const PAGES = '/((?!_next/)[^.]*)';

/** What a page is served with: shared caches may keep it (as Next says of a prerendered page); nothing in between may change it. */
export const PAGE_CACHE_CONTROL = 's-maxage=31536000, no-transform';

/** The files of the site that are pages of their own, as the report the product writes is. */
export const HTML_FILES = '/(.*)\\.html';

const nextConfig: NextConfig = {
  output: 'standalone',
  /** AGENTS.md at the root is where an agent reads how this repository works: the development server writes none beside it. */
  agentRules: false,
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  async redirects() {
    // One address for the site: `www.` goes to the apex, path and query kept
    return [{ source: '/:path*', has: [{ type: 'host', value: `www.${SITE_HOST}` }], destination: `${SITE_URL}/:path*`, permanent: true }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        // Every page is Markdown too (app/markdown): at its own address with `.md` after it, or for whoever asks for text/markdown there
        { source: '/index.md', destination: '/markdown' },
        { source: '/:path((?!_next/).*)\\.md', destination: '/markdown/:path' },
        { source: '/:path((?!_next/|markdown)[^.]*)', has: [{ type: 'header', key: 'accept', value: '.*text/markdown.*' }], destination: '/markdown/:path' },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    const commit = buildCommit();
    return [
      {
        source: '/(.*)',
        headers: [
          // Which build served this: what a deploy is checked against. Absent when the build did not record it.
          ...(commit ? [{ key: BUILD_COMMIT_HEADER, value: commit }] : []),
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Every page (a path with no file extension): a proxy or CDN in front may cache it, and must not alter it.
        // A CDN that adds its own script to pages (Cloudflare's analytics beacon) leaves these alone, so the site
        // keeps loading nothing from another origin. The caching is Next's own for a prerendered page.
        source: PAGES,
        // The Markdown answered there says it was asked for (Next writes its own `Vary` on the page itself): a cache never
        // gives it to a browser.
        headers: [{ key: 'Cache-Control', value: PAGE_CACHE_CONTROL }, { key: 'Vary', value: 'Accept' }],
      },
      {
        // As Next serves a file of `public/`, and left alone by whatever stands in front, as every page is
        source: HTML_FILES,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=0, no-transform' }],
      },
      {
        // Once reached over https, a browser comes back over https for a year. Sent only when the proxy in front
        // says the request was https, and for this host alone.
        source: '/(.*)',
        has: [{ type: 'header', key: 'x-forwarded-proto', value: 'https' }],
        headers: [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }],
      },
    ];
  },
};

export default nextConfig;
