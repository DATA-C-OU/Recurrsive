/**
 * @module Passing a request on
 *
 * How a request that came to the dashboard goes to the server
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

/** What is passed on as it comes, for as long as it takes: what is told as it is made, and a whole program. */
const AS_IT_COMES = /^(?:text\/event-stream|application\/gzip)\b/;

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

  // An answer begins in time; one that is passed on as it comes goes on for as long as it takes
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
    const asItComes = AS_IT_COMES.test(response.headers.get('content-type') ?? '');
    if (asItComes) clearTimeout(timer);

    const responseHeaders = new Headers();
    response.headers.forEach((value, key) => {
      if (!SKIP_RESPONSE_HEADERS.has(key.toLowerCase())) responseHeaders.set(key, value);
    });

    return new NextResponse(response.status === 204 ? null : asItComes ? response.body : await response.arrayBuffer(), {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const { status, error: name, message, headers: said } = upstreamFailure(error, PROXY_TIMEOUT_MS);
    console.error(`[API Proxy] Failed to proxy ${request.method} ${target.pathname}: ${message}`);
    return NextResponse.json({ error: name, message }, { status, headers: said });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Passes on what a program sends to the dashboard's address (an agent, an
 * installer): the server answers for it, told at which address it was asked.
 * The browser's session has no part in it, so a page of another site gains
 * nothing by calling it.
 */
export function passOnAsAsked(request: NextRequest, path: string): Promise<NextResponse> {
  const headers = headersToPassOn(request);
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (host) headers.set('x-forwarded-host', host);
  headers.set('x-forwarded-proto', isHttps(request) ? 'https' : 'http');
  return passOn(request, path, headers);
}
