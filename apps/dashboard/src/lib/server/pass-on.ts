/**
 * @module Passing a request on
 *
 * How a request that came to the dashboard goes to the Recurrsive server
 * beside it: the headers of the one connection stay behind, and never a
 * cookie goes on. Used by the API proxy (which adds the session's token) and
 * by the addresses agents use, which carry credentials of their own.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { isHttps, PROXY_TIMEOUT_MS, upstreamBaseUrl, upstreamFailure } from '@/lib/server/session';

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

/** The headers of a request that go on with it. */
export function headersToPassOn(request: NextRequest): Headers {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!SKIP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  // What the browser reads is not what fetch here reads (zstd): the server beside this one answers plainly, and
  // what goes to the browser is compressed on its way out
  headers.set('accept-encoding', 'identity');
  return headers;
}

/** Passes a request on to a path of the server, and its answer back. */
export async function passOn(request: NextRequest, path: string, headers: Headers): Promise<NextResponse> {
  const target = new URL(`${upstreamBaseUrl()}${path}`);
  request.nextUrl.searchParams.forEach((value, key) => {
    target.searchParams.append(key, value);
  });

  // An answer begins in time; one that is told as it is made goes on for as long as it takes
  const answerInTime = new AbortController();
  const timer = setTimeout(() => answerInTime.abort(new DOMException('No answer in time', 'TimeoutError')), PROXY_TIMEOUT_MS);
  try {
    const response = await fetch(target, {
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

    return new NextResponse(response.status === 204 ? null : told ? response.body : await response.arrayBuffer(), {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const { status, message } = upstreamFailure(error, PROXY_TIMEOUT_MS);
    console.error(`[API Proxy] Failed to proxy ${request.method} ${target.pathname}: ${message}`);
    return NextResponse.json({ error: status === 504 ? 'Gateway Timeout' : 'Bad Gateway', message }, { status });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Passes on what an agent sends to the dashboard's address: the server
 * answers for it, told at which address it was asked. The browser's session
 * has no part in it, so a page of another site gains nothing by calling it.
 */
export function passOnForAgents(request: NextRequest, path: string): Promise<NextResponse> {
  const headers = headersToPassOn(request);
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host) headers.set('x-forwarded-host', host);
  headers.set('x-forwarded-proto', isHttps(request) ? 'https' : 'http');
  return passOn(request, path, headers);
}
