import type { NextConfig } from 'next';
import { PRODUCT } from '../../packages/core/src/product';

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
export const BUILD_COMMIT_HEADER = `x-${PRODUCT.id}-commit`;

/** The commit this site was built from (`BUILD_COMMIT`, from the image's `GIT_SHA` build argument), or null. */
export function buildCommit(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const commit = env[PRODUCT.setting('BUILD_COMMIT')]?.trim() ?? '';
  return /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
}

/** What installs the command line: one line in a terminal fetches it from this site's address and runs it (lib/site.ts). */
export const INSTALLERS = ['install.sh', 'install.ps1'] as const;

/** Every page of the site: a path without a file extension, outside Next's own assets. */
export const PAGES = '/((?!_next/)[^.]*)';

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
    return [
      { source: '/:path*', has: [{ type: 'host', value: `www.${PRODUCT.domain}` }], destination: `${PRODUCT.site}/:path*`, permanent: true },
      // A server hands out the command line that matches it, and here it is its maker's. Not for good: a browser would keep it
      ...INSTALLERS.map((file) => ({ source: `/${file}`, destination: `${PRODUCT.server}/${file}`, permanent: false })),
    ];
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
        // The Markdown answered at a page's address says it was asked for (Next writes its own `Vary` on the page itself):
        // a cache never gives it to a browser. That nothing in between may alter a page is not said here but as the
        // answer leaves (src/instrumentation.ts): said this early, Next would heed it too, and compress nothing.
        source: PAGES,
        headers: [{ key: 'Vary', value: 'Accept' }],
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
