/**
 * @module Auth route-handler logic
 *
 * Shared by `app/api/auth/**` route handlers. Kept out of the route files so
 * it can be unit-tested with plain `Request` objects.
 */

import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { safeRedirectPath } from '@/lib/redirect';
import {
  clearSessionCookie,
  clientContextHeaders,
  errorBody,
  isHttps,
  isSameOriginRequest,
  readJson,
  readSessionToken,
  setSessionCookie,
  upstreamBaseUrl,
  upstreamFailure,
  UPSTREAM_TIMEOUT_MS,
} from './session';
import { PRODUCT } from '@/lib/product';

const NO_STORE = { 'cache-control': 'no-store' };

function unreachable(err: unknown): NextResponse {
  const { status, error, message, headers } = upstreamFailure(err, UPSTREAM_TIMEOUT_MS);
  return NextResponse.json(errorBody(error, message), { status, headers: { ...NO_STORE, ...headers } });
}

function crossSite(): NextResponse {
  return NextResponse.json(
    errorBody('Forbidden', 'Cross-site requests are not allowed.'),
    { status: 403, headers: NO_STORE },
  );
}

/**
 * Forward a credential exchange (login, first-run setup, a link that lets a person in)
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
 * A one-time ticket for the event stream, asked for with the session this
 * browser holds in its HttpOnly cookie.
 *
 * A Next.js route handler cannot proxy a WebSocket upgrade, so the page
 * connects to the API server itself. It does so with a ticket that opens one
 * socket within half a minute and is worth nothing afterwards: the session
 * token never reaches the page's scripts, an address bar or a proxy's log.
 *
 * The response also carries the socket URL from `WS_URL`, read
 * at runtime (NEXT_PUBLIC_* values are fixed when the dashboard is built),
 * or null to let the browser use its build-time default.
 */
export async function websocketTicket(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) return crossSite();
  const token = readSessionToken(request);
  if (!token) {
    return NextResponse.json(errorBody('Unauthorized', 'Not signed in.'), { status: 401, headers: NO_STORE });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${upstreamBaseUrl()}/api/v1/auth/ws-ticket`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, ...clientContextHeaders(request) },
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    return unreachable(err);
  }
  const body = await readJson(upstream);
  const ticket = (body as { data?: { ticket?: unknown } } | null)?.data?.ticket;
  if (!upstream.ok || typeof ticket !== 'string' || !ticket) {
    const status = upstream.ok ? 502 : upstream.status;
    return NextResponse.json(
      upstream.ok ? errorBody('Bad Gateway', 'The API server did not return a ticket.') : (body ?? errorBody(upstream.statusText, `Request failed (${upstream.status})`)),
      { status, headers: NO_STORE },
    );
  }
  return NextResponse.json({ data: { ticket, url: process.env[PRODUCT.setting('WS_URL')] || null } }, { headers: NO_STORE });
}

// ─── Single sign-on ──────────────────────────────────────────────────────────

/**
 * The browser that started a sign-in: a random value this dashboard gave it
 * in a cookie and sent round through the identity provider. The sign-in is
 * completed only for the browser that holds the same value, so a link made
 * from somebody else's sign-in cannot sign this browser in as them.
 */
const SSO_STATE_COOKIE = `${PRODUCT.id}_sso_state`;
/** Where to go once signed in (a path of this dashboard). */
const SSO_REDIRECT_COOKIE = `${PRODUCT.id}_sso_redirect`;
/** How long a sign-in at the identity provider may take. */
const SSO_STATE_MAX_AGE_SECONDS = 600;

/** Why a sign-in through SSO did not complete: the login page shows the matching sentence. */
function loginWithError(request: NextRequest, reason: string, provider?: string | null): NextResponse {
  const url = new URL('/login', publicOrigin(request));
  url.searchParams.set('sso_error', reason);
  if (provider) url.searchParams.set('sso_provider', provider);
  const response = NextResponse.redirect(url, 303);
  clearSsoCookies(response, request);
  return response;
}

/** This dashboard's address as the browser knows it (behind a proxy, the forwarded host). */
function publicOrigin(request: NextRequest): string {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host;
  return `${isHttps(request) ? 'https' : 'http'}://${host}`;
}

function clearSsoCookies(response: NextResponse, request: NextRequest): void {
  for (const name of [SSO_STATE_COOKIE, SSO_REDIRECT_COOKIE]) {
    response.cookies.set({ name, value: '', httpOnly: true, secure: isHttps(request), sameSite: 'lax', path: '/', maxAge: 0 });
  }
}

/**
 * Start a sign-in through an identity provider: ask the API server where to
 * send the browser, remember this browser, and send it there.
 */
export async function startSso(request: NextRequest, provider: string): Promise<NextResponse> {
  const state = randomBytes(24).toString('base64url');
  let upstream: Response;
  try {
    upstream = await fetch(`${upstreamBaseUrl()}/api/v1/sso/login/${encodeURIComponent(provider)}?state=${state}`, {
      headers: clientContextHeaders(request),
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return loginWithError(request, 'unavailable');
  }
  const body = (await readJson(upstream)) as { redirectUrl?: unknown } | null;
  if (!upstream.ok || typeof body?.redirectUrl !== 'string' || !/^https?:\/\//.test(body.redirectUrl)) {
    return loginWithError(request, upstream.status === 404 ? 'unknown_provider' : 'unavailable');
  }

  const response = NextResponse.redirect(body.redirectUrl, 302);
  const cookie = { httpOnly: true, secure: isHttps(request), sameSite: 'lax' as const, path: '/', maxAge: SSO_STATE_MAX_AGE_SECONDS };
  response.cookies.set({ name: SSO_STATE_COOKIE, value: state, ...cookie });
  response.cookies.set({ name: SSO_REDIRECT_COOKIE, value: safeRedirectPath(request.nextUrl.searchParams.get('redirect')), ...cookie });
  response.headers.set('cache-control', 'no-store');
  return response;
}

/**
 * Complete a sign-in: the API server verified the assertion and sent the
 * browser here with a one-time code. For the browser that started it, the
 * code is exchanged for the session, kept in the HttpOnly cookie.
 */
export async function completeSso(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get('code') ?? '';
  const state = request.nextUrl.searchParams.get('state') ?? '';
  const expected = request.cookies.get(SSO_STATE_COOKIE)?.value ?? '';
  // Not the browser that started this sign-in (or it took longer than the cookie lives): nothing is exchanged
  if (!/^[0-9a-f]{64}$/.test(code) || !expected || state !== expected) return loginWithError(request, 'expired');

  let upstream: Response;
  try {
    upstream = await fetch(`${upstreamBaseUrl()}/api/v1/sso/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...clientContextHeaders(request) },
      body: JSON.stringify({ code, state }),
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return loginWithError(request, 'unavailable');
  }
  const body = (await readJson(upstream)) as { data?: { token?: unknown } } | null;
  const token = body?.data?.token;
  if (!upstream.ok || typeof token !== 'string' || !token) {
    return loginWithError(request, upstream.status === 403 ? 'disabled' : upstream.status === 401 ? 'expired' : 'unavailable');
  }

  const target = safeRedirectPath(request.cookies.get(SSO_REDIRECT_COOKIE)?.value);
  const response = NextResponse.redirect(new URL(target, publicOrigin(request)), 303);
  clearSsoCookies(response, request);
  setSessionCookie(response, request, token);
  response.headers.set('cache-control', 'no-store');
  return response;
}
