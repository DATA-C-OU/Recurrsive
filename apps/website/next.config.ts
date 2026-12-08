import type { NextConfig } from 'next';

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

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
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
