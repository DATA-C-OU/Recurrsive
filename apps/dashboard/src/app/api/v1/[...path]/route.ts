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
import { isSameOriginRequest, PROXY_TIMEOUT_MS, readSessionToken, refreshIfExpiring, setSessionCookie, upstreamBaseUrl, upstreamFailure } from '@/lib/server/session';

/** Request headers never forwarded upstream. */
const SKIP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'transfer-encoding',
  'keep-alive',
  'content-length',
  'cookie',
]);

/** Response headers never copied back. */
const SKIP_RESPONSE_HEADERS = new Set([
  'connection',
  'transfer-encoding',
  'keep-alive',
  'content-encoding',
  'content-length',
  'set-cookie',
]);

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function handler(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await params;
  const targetPath = `/api/v1/${path.map(encodeURIComponent).join('/')}`;
  const targetUrl = new URL(`${upstreamBaseUrl()}${targetPath}`);
  request.nextUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.append(key, value);
  });

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!SKIP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  // What the browser reads is not what fetch here reads (zstd): the server beside this one answers plainly, and
  // what goes to the browser is compressed on its way out
  headers.set('accept-encoding', 'identity');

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

  // An answer begins in time; one that is told as it is made goes on for as long as it takes
  const answerInTime = new AbortController();
  const timer = setTimeout(() => answerInTime.abort(new DOMException('No answer in time', 'TimeoutError')), PROXY_TIMEOUT_MS);
  try {
    const response = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: request.method !== 'GET' && request.method !== 'HEAD' ? await request.arrayBuffer() : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: answerInTime.signal,
    });
    const told = response.headers.get('content-type')?.startsWith('text/event-stream') === true;
    if (told) clearTimeout(timer);

    const responseHeaders = new Headers();
    response.headers.forEach((value, key) => {
      if (!SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) responseHeaders.set(key, value);
    });

    const proxied = new NextResponse(response.status === 204 ? null : told ? response.body : await response.arrayBuffer(), {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
    if (refreshed) setSessionCookie(proxied, request, refreshed);
    return proxied;
  } catch (error) {
    const { status, message } = upstreamFailure(error, PROXY_TIMEOUT_MS);
    console.error(`[API Proxy] Failed to proxy ${request.method} ${targetPath}: ${message}`);
    return NextResponse.json({ error: status === 504 ? 'Gateway Timeout' : 'Bad Gateway', message }, { status });
  } finally {
    clearTimeout(timer);
  }
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
