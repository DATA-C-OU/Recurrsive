/**
 * @module API Proxy Route
 *
 * Catch-all route that forwards `/api/v1/*` from the browser to the
 * Recurrsive API server at runtime (INTERNAL_API_URL, then
 * NEXT_PUBLIC_API_URL, then http://localhost:3000).
 *
 * Authentication: the session JWT lives in the HttpOnly `recurrsive_token`
 * cookie, which browser code cannot read. This route attaches it upstream as
 * `Authorization: Bearer <token>` (unless the caller sent its own
 * Authorization header, e.g. an API key) and never forwards the browser's
 * cookies to the API server.
 *
 * Tokens close to expiry are refreshed (`POST /api/v1/auth/refresh`) and
 * the cookie updated, so an active session does not end when its 1-hour
 * token does.
 *
 * CSRF: the cookie is SameSite=Lax, and state-changing methods are
 * additionally refused unless the request comes from this origin.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { headersToPassOn, passOn } from '@/lib/server/pass-on';
import { isSameOriginRequest, readSessionToken, refreshIfExpiring, setSessionCookie } from '@/lib/server/session';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function handler(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await params;
  const targetPath = `/api/v1/${path.map(encodeURIComponent).join('/')}`;
  const headers = headersToPassOn(request);

  let token = readSessionToken(request);
  let refreshed: string | null = null;
  if (!headers.has('authorization') && token) {
    if (!SAFE_METHODS.has(request.method) && !isSameOriginRequest(request)) {
      return NextResponse.json(
        { error: 'Forbidden', message: 'Cross-site requests are not allowed.' },
        { status: 403 },
      );
    }
    refreshed = await refreshIfExpiring(request, token);
    if (refreshed) token = refreshed;
    headers.set('authorization', `Bearer ${token}`);
  }

  const answer = await passOn(request, targetPath, headers);
  if (refreshed) setSessionCookie(answer, request, refreshed);
  return answer;
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
