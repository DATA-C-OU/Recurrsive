/**
 * @module Auth route-handler logic
 *
 * Shared by `app/api/auth/**` route handlers. Kept out of the route files so
 * it can be unit-tested with plain `Request` objects.
 */

import { NextResponse, type NextRequest } from 'next/server';
import {
  clearSessionCookie,
  clientContextHeaders,
  errorBody,
  isSameOriginRequest,
  readJson,
  readSessionToken,
  setSessionCookie,
  upstreamBaseUrl,
  upstreamFailure,
  UPSTREAM_TIMEOUT_MS,
} from './session';

const NO_STORE = { 'cache-control': 'no-store' };

function unreachable(err: unknown): NextResponse {
  const { status, message } = upstreamFailure(err, UPSTREAM_TIMEOUT_MS);
  return NextResponse.json(
    errorBody(status === 504 ? 'Gateway Timeout' : 'Bad Gateway', message),
    { status, headers: NO_STORE },
  );
}

function crossSite(): NextResponse {
  return NextResponse.json(
    errorBody('Forbidden', 'Cross-site requests are not allowed.'),
    { status: 403, headers: NO_STORE },
  );
}

/**
 * Forward a credential exchange (login, first-run setup, invite acceptance)
 * to the API server. On success the returned session JWT is stored in the
 * HttpOnly cookie and removed from the body sent to the browser.
 */
export async function exchangeCredentials(request: NextRequest, upstreamPath: string): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return crossSite();

  let upstream: Response;
  try {
    upstream = await fetch(`${upstreamBaseUrl()}${upstreamPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...clientContextHeaders(request) },
      body: await request.text(),
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    return unreachable(err);
  }

  const body = await readJson(upstream);
  if (!upstream.ok) {
    return NextResponse.json(body ?? errorBody(upstream.statusText, `Request failed (${upstream.status})`), {
      status: upstream.status,
      headers: NO_STORE,
    });
  }

  const data = (body as { data?: { token?: unknown; user?: unknown } } | null)?.data;
  if (typeof data?.token !== 'string' || !data.token) {
    return NextResponse.json(
      errorBody('Bad Gateway', 'The API server did not return a session token.'),
      { status: 502, headers: NO_STORE },
    );
  }

  const response = NextResponse.json({ data: { user: data.user ?? null } }, { status: 200, headers: NO_STORE });
  setSessionCookie(response, request, data.token);
  return response;
}

/** End the server-side session (POST /api/v1/auth/logout) and clear the cookie. */
export async function logout(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return crossSite();

  const token = readSessionToken(request);
  let serverMessage: string | null = null;
  if (token) {
    try {
      const upstream = await fetch(`${upstreamBaseUrl()}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, ...clientContextHeaders(request) },
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      // 401 means the session had already ended server-side; nothing left to revoke.
      if (!upstream.ok && upstream.status !== 401) {
        const body = (await readJson(upstream)) as { message?: string } | null;
        serverMessage = body?.message ?? `Server logout failed (${upstream.status})`;
      }
    } catch (err) {
      serverMessage = `The API server could not be reached to end the session (${err instanceof Error ? err.message : String(err)}).`;
    }
  }

  // The cookie is cleared either way so this browser is signed out; the
  // response says whether the server-side session was confirmed revoked.
  const response = NextResponse.json(
    { data: { revoked: serverMessage === null, message: serverMessage } },
    { status: 200, headers: NO_STORE },
  );
  clearSessionCookie(response, request);
  return response;
}

/** Return the signed-in user (from GET /api/v1/auth/me), or `null` when there is no valid session. */
export async function currentSession(request: NextRequest): Promise<NextResponse> {
  const token = readSessionToken(request);
  if (!token) return NextResponse.json({ data: { user: null } }, { headers: NO_STORE });

  let upstream: Response;
  try {
    upstream = await fetch(`${upstreamBaseUrl()}/api/v1/auth/me`, {
      headers: { authorization: `Bearer ${token}`, ...clientContextHeaders(request) },
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    return unreachable(err);
  }

  if (upstream.status === 401) {
    const response = NextResponse.json({ data: { user: null } }, { headers: NO_STORE });
    clearSessionCookie(response, request);
    return response;
  }
  const body = await readJson(upstream);
  if (!upstream.ok) {
    return NextResponse.json(body ?? errorBody(upstream.statusText, `Request failed (${upstream.status})`), {
      status: upstream.status,
      headers: NO_STORE,
    });
  }
  const user = (body as { data?: unknown } | null)?.data ?? null;
  return NextResponse.json({ data: { user } }, { headers: NO_STORE });
}

/**
 * Hand the session token to this dashboard's own pages so they can open the
 * WebSocket.
 *
 * Why: the server authenticates `/ws` only through a `?token=` query
 * parameter, and Next.js route handlers cannot proxy a WebSocket upgrade, so
 * the browser has to connect to the API server directly with the token. The
 * token is released only to same-origin requests (`Sec-Fetch-Site:
 * same-origin`, or a matching Origin/Referer), never cached, and the browser
 * still cannot read it from the cookie. This is weaker than keeping it
 * strictly server-side (script running on the dashboard origin can fetch
 * it); a WebSocket-capable reverse proxy that injects the header would close
 * that gap.
 *
 * The response also carries the socket URL from `RECURRSIVE_WS_URL`, read
 * at runtime (NEXT_PUBLIC_* values are fixed when the dashboard is built),
 * or null to let the browser use its build-time default.
 */
export function websocketToken(request: NextRequest): NextResponse {
  if (!isSameOriginRequest(request)) return crossSite();
  const token = readSessionToken(request);
  if (!token) {
    return NextResponse.json(errorBody('Unauthorized', 'Not signed in.'), { status: 401, headers: NO_STORE });
  }
  const url = process.env.RECURRSIVE_WS_URL || null;
  return NextResponse.json({ data: { token, url } }, { headers: NO_STORE });
}
