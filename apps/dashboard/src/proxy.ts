/**
 * @module Dashboard Proxy (route gate and content security policy)
 *
 * Next.js 16 renamed the `middleware` file convention to `proxy`. This runs
 * before every page render and does two things.
 *
 * 1. It redirects to /login when the HttpOnly session cookie is missing or
 *    its token has expired. Only structure and expiry are checked here (the
 *    dashboard does not hold the server's signing key). The API server
 *    verifies the token on every request; a revoked session therefore gets a
 *    401 from the API, after which the client signs out and returns to
 *    /login.
 *
 * 2. It gives every page a Content-Security-Policy with a nonce made for
 *    that one response. Scripts run only when they carry the nonce (Next.js
 *    puts it on its own), so markup that reached a page some other way does
 *    not run. Pages are rendered per request (`dynamic = 'force-dynamic'` in
 *    the root layout), which a nonce needs.
 *
 * A proxy that adds a script of its own to the pages it passes copies the
 * page's nonce onto it, so this policy lets it run. That is refused where
 * every page leaves the server, not here: `instrumentation.ts`.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { isHttps, isTokenUsable, SESSION_COOKIE } from '@/lib/server/session';

/** Pages that do not require a session (exact match or prefix + '/'). */
const PUBLIC_PATHS = ['/login', '/setup', '/invite'];

/**
 * Where the browser opens the event stream: the API server, another origin
 * than this dashboard. The same choice the page makes (`lib/live.tsx`):
 * `RECURRSIVE_WS_URL` at run time, else the API address built in, else the
 * development default. Null when that is not an address.
 */
export function socketSource(env: Record<string, string | undefined> = process.env): string | null {
  const address = env['RECURRSIVE_WS_URL'] || env['NEXT_PUBLIC_API_URL'] || 'http://localhost:3000';
  try {
    const url = new URL(address);
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)) return null;
    return `${url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss' : 'ws'}://${url.host}`;
  } catch {
    return null;
  }
}

/**
 * The policy for one response. `strict-dynamic`: a script that carries the
 * nonce may load the chunks it needs; nothing else runs. Inline `style`
 * attributes stay allowed (a progress bar's width is one); they cannot run
 * code.
 */
export function contentSecurityPolicy(nonce: string, options: { https: boolean; development?: boolean; socket?: string | null }): string {
  const dev = options.development ?? process.env.NODE_ENV === 'development';
  const socket = options.socket === undefined ? socketSource() : options.socket;
  return [
    "default-src 'self'",
    // React's development build evaluates strings to rebuild server stack traces; production does not
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // In development styles are injected as they change, without a nonce
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${["'self'", ...(socket ? [socket] : [])].join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only where the page itself came over https: on plain http (a first look on localhost) it would break the page's own requests
    ...(options.https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** The header every page carries when the build recorded its commit: what a deploy is checked against. */
export const BUILD_COMMIT_HEADER = 'x-recurrsive-commit';

/** The commit this dashboard was built from (`RECURRSIVE_BUILD_COMMIT`, from the image's `GIT_SHA` build argument), or null. */
export function buildCommit(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const commit = env['RECURRSIVE_BUILD_COMMIT']?.trim() ?? '';
  return /^[0-9a-f]{7,40}$/.test(commit) ? commit : null;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // API routes authenticate themselves (the proxy route forwards to the server) and answer data, not pages
  if (pathname.startsWith('/api/')) return NextResponse.next();

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!isPublic && !isTokenUsable(request.cookies.get(SESSION_COOKIE)?.value)) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString('base64');
  const policy = contentSecurityPolicy(nonce, { https: isHttps(request) });
  // On the request, where the renderer reads the nonce for the scripts it writes; on the response, for the browser
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  const commit = buildCommit();
  if (commit) response.headers.set(BUILD_COMMIT_HEADER, commit);
  return response;
}

export const config = {
  // Skip static assets and image optimization.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt)$).*)'],
};
