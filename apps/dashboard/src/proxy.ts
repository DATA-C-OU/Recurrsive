/**
 * @module Dashboard Proxy (route gate)
 *
 * Next.js 16 renamed the `middleware` file convention to `proxy`. This runs
 * before every page render: it redirects to /login when the HttpOnly session
 * cookie is missing or its token has expired, and sends the old top-level
 * addresses of project pages to their place under /projects/<slug>.
 *
 * Only structure and expiry are checked here (the dashboard does not hold the
 * server's signing key). The API server verifies the token on every request;
 * a revoked session therefore gets a 401 from the API, after which the
 * client signs out and returns to /login.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { isTokenUsable, SESSION_COOKIE } from '@/lib/server/session';
import { legacyRedirect } from '@/lib/legacy-routes';
import { LAST_PROJECT_COOKIE } from '@/lib/project-selection';

/** Pages that do not require a session (exact match or prefix + '/'). */
const PUBLIC_PATHS = ['/login', '/setup', '/invite'];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isPublic) return NextResponse.next();

  // API routes authenticate themselves (the proxy route forwards to the server).
  if (pathname.startsWith('/api/')) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!isTokenUsable(token)) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  // A project's pages moved under /projects/<slug>: old addresses open the last project opened
  const moved = legacyRedirect(pathname, search, request.cookies.get(LAST_PROJECT_COOKIE)?.value);
  if (moved) return NextResponse.redirect(new URL(moved, request.url));

  return NextResponse.next();
}

export const config = {
  // Skip static assets and image optimisation.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt)$).*)'],
};
