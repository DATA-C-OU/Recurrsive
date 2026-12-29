/**
 * @module Server-side session helpers
 *
 * Used only by route handlers (`app/api/**`) and `proxy.ts`. The session JWT
 * issued by the server lives in an HttpOnly cookie that browser
 * JavaScript cannot read; route handlers attach it to upstream requests as
 * `Authorization: Bearer`.
 */

import type { NextRequest, NextResponse } from 'next/server';
import { AWAY_HEADER } from '@/lib/away-header';
import { PRODUCT } from '@/lib/product';

/** Name of the HttpOnly cookie holding the server-issued session JWT. */
export const SESSION_COOKIE = `${PRODUCT.id}_token`;

/** Fallback lifetime when the token carries no `exp` claim (7 days, the server default). */
const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

/** How long the dashboard's server waits for the API on sign-in, session and refresh calls. */
export const UPSTREAM_TIMEOUT_MS = 30_000;

/** How long a proxied API request may take (reports and exports are generated on request). */
export const PROXY_TIMEOUT_MS = 60_000;

/** Why a connection failed, as the system names it ("ECONNREFUSED"): `fetch` itself says only that it did. */
function causeOf(err: unknown): string {
  const cause = err instanceof Error ? err.cause : undefined;
  if (cause instanceof Error) return 'code' in cause && typeof cause.code === 'string' ? cause.code : cause.message;
  return err instanceof Error ? err.message : String(err);
}

/** What the dashboard answers in the API server's place: it was reached and took too long, or it is not there (`AWAY_HEADER`). */
export function upstreamFailure(err: unknown, timeoutMs: number): { status: 502 | 504; error: string; message: string; headers: Record<string, string> } {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return { status: 504, error: 'Gateway Timeout', message: `The ${PRODUCT.name} server did not answer within ${Math.round(timeoutMs / 1000)} s.`, headers: {} };
  }
  return { status: 502, error: 'Bad Gateway', message: `The ${PRODUCT.name} server could not be reached (${causeOf(err)}).`, headers: { [AWAY_HEADER]: '1' } };
}

/** Upstream API server URL, resolved at runtime (container-to-container first). */
export function upstreamBaseUrl(): string {
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3000'
  ).replace(/\/$/, '');
}

/** True when the original request reached us over HTTPS (directly or via a TLS-terminating proxy). */
export function isHttps(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (forwarded) return forwarded === 'https';
  return request.nextUrl.protocol === 'https:';
}

/** Decode the JWT payload without verifying it (the API server verifies every use). */
export function decodeTokenPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
    const payload: unknown = JSON.parse(atob(padded));
    return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Structural check used for page gating: a JWT with a subject that has not expired. */
export function isTokenUsable(token: string | undefined): token is string {
  if (!token) return false;
  const payload = decodeTokenPayload(token);
  if (!payload || typeof payload.sub !== 'string') return false;
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) return false;
  return true;
}

/** Read the session token from the request cookie. */
export function readSessionToken(request: NextRequest): string | undefined {
  return request.cookies.get(SESSION_COOKIE)?.value || undefined;
}

/** Set the HttpOnly session cookie on a response; lifetime follows the token's `exp`. */
export function setSessionCookie(response: NextResponse, request: NextRequest, token: string): void {
  const exp = decodeTokenPayload(token)?.exp;
  const maxAge = typeof exp === 'number'
    ? Math.max(0, Math.floor(exp - Date.now() / 1000))
    : DEFAULT_MAX_AGE_SECONDS;
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: isHttps(request),
    sameSite: 'lax',
    path: '/',
    maxAge,
  });
}

/** Remove the session cookie. */
export function clearSessionCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set({
    name: SESSION_COOKIE,
    value: '',
    httpOnly: true,
    secure: isHttps(request),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

/**
 * Whether a request was made by a page of this dashboard (same origin).
 *
 * Browsers send `Sec-Fetch-Site` on every request; where it is missing we
 * fall back to comparing `Origin` (or `Referer`) with the request's host.
 * Requests that carry neither are treated as cross-site.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const source = request.headers.get('origin') ?? request.headers.get('referer');
  if (!source) return false;
  try {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    return new URL(source).host === host;
  } catch {
    return false;
  }
}

/** Headers to forward upstream so the server records the real client for sessions and rate limits. */
export function clientContextHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {};
  const ua = request.headers.get('user-agent');
  if (ua) headers['user-agent'] = ua;
  const xff = request.headers.get('x-forwarded-for');
  if (xff) headers['x-forwarded-for'] = xff;
  return headers;
}

/** Read an upstream JSON body, tolerating empty or non-JSON responses. */
export async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: res.statusText || 'Upstream error', message: text.slice(0, 500) };
  }
}

/** `{ error, message }` body used by the dashboard's own route handlers. */
export function errorBody(error: string, message: string): { error: string; message: string } {
  return { error, message };
}

/** Refresh tokens that expire within this window (the server issues 1-hour tokens). */
const REFRESH_WINDOW_SECONDS = 15 * 60;

/**
 * When the session token is close to expiry, exchange it for a fresh one
 * (`POST /api/v1/auth/refresh`; the server never extends past the
 * session's absolute expiry). Returns the new token, or null when no
 * refresh was needed or the server declined.
 */
export async function refreshIfExpiring(request: NextRequest, token: string): Promise<string | null> {
  const exp = decodeTokenPayload(token)?.exp;
  if (typeof exp !== 'number' || exp - Date.now() / 1000 > REFRESH_WINDOW_SECONDS) return null;
  try {
    const res = await fetch(`${upstreamBaseUrl()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, ...clientContextHeaders(request) },
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = (await readJson(res)) as { data?: { token?: unknown } } | null;
    return typeof body?.data?.token === 'string' ? body.data.token : null;
  } catch {
    return null;
  }
}
