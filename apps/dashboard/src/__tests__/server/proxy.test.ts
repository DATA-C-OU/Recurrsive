// @vitest-environment node
/**
 * The /api/v1 proxy route turns the HttpOnly cookie into a Bearer token,
 * never forwards browser cookies, and refuses cross-site writes. The page
 * gate (proxy.ts) redirects when the cookie is missing or expired, and gives
 * every page a Content-Security-Policy with a nonce of its own.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../../app/api/v1/[...path]/route';
import { GET as wellKnown } from '../../app/.well-known/[...path]/route';
import { GET as installer } from '../../app/install.sh/route';
import { GET as installerForWindows } from '../../app/install.ps1/route';
import { GET as archive } from '../../app/install/[file]/route';
import { POST as mcp } from '../../app/mcp/route';
import { POST as oauth } from '../../app/oauth/[step]/route';
import { BUILD_COMMIT_HEADER, contentSecurityPolicy, proxy, socketSource } from '../../proxy';
import { SESSION_COOKIE } from '../../lib/server/session';
import nextConfig from '../../../next.config';
import { fetchMock } from '../fixtures';
import { PRODUCT } from '@/lib/product';


function token(exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', role: 'admin', exp })}.sig`;
}
const VALID = token(Math.floor(Date.now() / 1000) + 3600);
const EXPIRED = token(Math.floor(Date.now() / 1000) - 10);

function req(url: string, init: { method?: string; cookie?: string; site?: string; body?: unknown; auth?: string } = {}) {
  const headers = new Headers({ 'sec-fetch-site': init.site ?? 'same-origin' });
  if (init.cookie) headers.set('cookie', `${SESSION_COOKIE}=${init.cookie}; other=1`);
  if (init.auth) headers.set('authorization', init.auth);
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  return new NextRequest(new URL(url, 'http://dash.local'), {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const params = (...path: string[]) => ({ params: Promise.resolve({ path }) });

describe('API proxy route', () => {
  beforeEach(() => fetchMock.mockReset());

  it('sends the cookie token as Bearer and does not forward cookies', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const res = await GET(req('/api/v1/findings?severity=high', { cookie: VALID }), params('findings'));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/findings\?severity=high$/);
    const headers = init.headers as Headers;
    expect(headers.get('authorization')).toBe(`Bearer ${VALID}`);
    expect(headers.get('cookie')).toBeNull();
  });

  it('keeps an explicit Authorization header (API keys)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await GET(req('/api/v1/findings', { cookie: VALID, auth: 'Bearer rk_123' }), params('findings'));
    expect((fetchMock.mock.calls[0]![1].headers as Headers).get('authorization')).toBe('Bearer rk_123');
  });

  it('asks the server for an answer it can read, whatever encodings the browser reads', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const asked = req('/api/v1/findings', { cookie: VALID });
    asked.headers.set('accept-encoding', 'gzip, deflate, br, zstd');
    await GET(asked, params('findings'));
    expect((fetchMock.mock.calls[0]![1].headers as Headers).get('accept-encoding')).toBe('identity');
  });

  it('refuses a cross-site write that would ride on the cookie', async () => {
    const res = await POST(req('/api/v1/analyze', { method: 'POST', cookie: VALID, site: 'cross-site', body: {} }), params('analyze'));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes upstream errors through unchanged', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Not Found', message: 'Finding x not found' }), { status: 404 }));
    const res = await GET(req('/api/v1/findings/x', { cookie: VALID }), params('findings', 'x'));
    expect(res.status).toBe(404);
    expect((await res.json()).message).toBe('Finding x not found');
  });

  it('refreshes a token close to expiry and updates the cookie', async () => {
    const expiring = token(Math.floor(Date.now() / 1000) + 300);
    const fresh = token(Math.floor(Date.now() / 1000) + 3600);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: fresh } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const res = await GET(req('/api/v1/findings', { cookie: expiring }), params('findings'));

    const [refreshUrl, refreshInit] = fetchMock.mock.calls[0]!;
    expect(String(refreshUrl)).toMatch(/\/api\/v1\/auth\/refresh$/);
    expect(refreshInit.headers.authorization).toBe(`Bearer ${expiring}`);
    expect((fetchMock.mock.calls[1]![1].headers as Headers).get('authorization')).toBe(`Bearer ${fresh}`);
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=${fresh}`);
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  });

  it('keeps using the current token when the server declines a refresh', async () => {
    const expiring = token(Math.floor(Date.now() / 1000) + 300);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Unauthorized', message: 'cannot be refreshed' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const res = await GET(req('/api/v1/findings', { cookie: expiring }), params('findings'));
    expect((fetchMock.mock.calls[1]![1].headers as Headers).get('authorization')).toBe(`Bearer ${expiring}`);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('answers 502 with the reason when the server is unreachable', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const res = await GET(req('/api/v1/findings', { cookie: VALID }), params('findings'));
    expect(res.status).toBe(502);
    expect((await res.json()).message).toContain('ECONNREFUSED');
  });

  it('hands on what is told as it is made, a piece as it comes', async () => {
    let more: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { more = c; } });
    fetchMock.mockResolvedValueOnce(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } }));
    const res = await POST(req('/api/v1/ask', { method: 'POST', cookie: VALID, body: { question: 'x' } }), params('ask'));
    expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
    const reader = res.body!.getReader();
    // The first is read while the second is not made yet
    for (const piece of ['data: 1\n\n', 'data: 2\n\n']) {
      more!.enqueue(new TextEncoder().encode(piece));
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(piece);
    }
    more!.close();
    expect((await reader.read()).done).toBe(true);
  });

  it('bounds every request and answers 504 when the server does not answer in time', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    const res = await GET(req('/api/v1/findings', { cookie: VALID }), params('findings'));
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ error: 'Gateway Timeout', message: `The ${PRODUCT.name} server did not answer within 60 s.` });
  });
});

describe('the command line, handed out at this address', () => {
  beforeEach(() => fetchMock.mockReset());

  it('comes from the server, which is told the address its installer was asked at, and needs no session', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('#!/bin/sh', { headers: { 'content-type': 'text/plain; charset=utf-8' } })));
    for (const [path, route] of [['/install.sh', installer], ['/install.ps1', installerForWindows]] as const) {
      const asked = req(path, { cookie: VALID });
      asked.headers.set('x-forwarded-host', 'app.example.test');
      asked.headers.set('x-forwarded-proto', 'https');
      expect(await (await route(asked)).text()).toBe('#!/bin/sh');
      const [url, init] = fetchMock.mock.calls.at(-1)!;
      expect(new URL(String(url)).pathname).toBe(path);
      expect([init.headers.get('cookie'), init.headers.get('x-forwarded-host')]).toEqual([null, 'app.example.test']);
      expect(proxy(req(path)).headers.get('location'), path).toBeNull();
    }
  });

  it('is passed on a piece at a time, whatever its name holds', async () => {
    let more: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { more = c; } });
    fetchMock.mockResolvedValueOnce(new Response(body, { headers: { 'content-type': 'application/gzip' } }));
    const reader = (await archive(req('/install/a.tgz'), { params: Promise.resolve({ file: '../api/v1/users' }) })).body!.getReader();
    expect(new URL(String(fetchMock.mock.calls[0]![0])).pathname).toBe('/install/..%2Fapi%2Fv1%2Fusers');
    more!.enqueue(new Uint8Array([1]));
    expect((await reader.read()).value).toEqual(new Uint8Array([1]));
    more!.close();
    expect(proxy(req('/install/a.tgz')).headers.get('location')).toBeNull();
    // A page that only begins like it is a page
    expect(proxy(req('/installed')).headers.get('location')).toContain('/login');
  });
});

describe('the addresses agents use', () => {
  beforeEach(() => fetchMock.mockReset());

  it('go to the server, told at which address they were asked, and never with the session of the browser', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('{}', { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="x"' } })));
    const asked = req('/mcp?project=web', { method: 'POST', cookie: VALID, site: 'cross-site', body: {} });
    asked.headers.set('x-forwarded-host', 'app.example.test');
    asked.headers.set('x-forwarded-proto', 'https');
    const res = await mcp(asked);
    expect([res.status, res.headers.get('www-authenticate')]).toEqual([401, 'Bearer resource_metadata="x"']);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/mcp\?project=web$/);
    const headers = init.headers as Headers;
    expect([headers.get('authorization'), headers.get('cookie'), headers.get('x-forwarded-host'), headers.get('x-forwarded-proto')]).toEqual([null, null, 'app.example.test', 'https']);

    // Straight to the dashboard, with nothing before it: the host it was asked at
    await oauth(new NextRequest('http://localhost:3100/oauth/token', { method: 'POST', headers: { host: 'localhost:3100' }, body: 'grant_type=refresh_token' }), { params: Promise.resolve({ step: 'token' }) });
    const direct = fetchMock.mock.calls[1]![1].headers as Headers;
    expect([direct.get('x-forwarded-host'), direct.get('x-forwarded-proto')]).toEqual(['localhost:3100', 'http']);
  });

  it('are those and no others: the rest of the server is not reached through them', async () => {
    expect((await oauth(req('/oauth/authorize', { method: 'POST' }), { params: Promise.resolve({ step: 'authorize' }) })).status).toBe(404);
    expect((await wellKnown(req('/.well-known/security.txt'), params('security.txt'))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    // and need no session: an agent has none
    for (const path of ['/mcp', '/oauth/token', '/.well-known/oauth-authorization-server']) expect(proxy(req(path)).headers.get('location'), path).toBeNull();
    expect(proxy(req('/connect?client_id=x')).headers.get('location')).toContain('/login?redirect=%2Fconnect%3Fclient_id%3Dx');
  });
});

describe('page gate (proxy.ts)', () => {
  it('lets a request with a usable session through', () => {
    expect(proxy(req('/', { cookie: VALID })).headers.get('location')).toBeNull();
    expect(proxy(req('/projects/web/findings', { cookie: VALID })).headers.get('location')).toBeNull();
    expect(proxy(req('/rules', { cookie: VALID })).headers.get('location')).toBeNull();
  });

  it('redirects to /login without a cookie, keeping the target', () => {
    const res = proxy(req('/findings?severity=high'));
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('redirect')).toBe('/findings?severity=high');
  });

  it('redirects when the token has expired', () => {
    expect(proxy(req('/', { cookie: EXPIRED })).headers.get('location')).toContain('/login');
  });

  it('leaves public pages and API routes alone', () => {
    expect(proxy(req('/login')).headers.get('location')).toBeNull();
    expect(proxy(req('/link')).headers.get('location')).toBeNull();
    expect(proxy(req('/api/auth/session')).headers.get('location')).toBeNull();
  });
});

describe('content security policy (proxy.ts)', () => {
  const policyOf = (res: Response) => res.headers.get('content-security-policy');
  const directive = (policy: string, name: string) => policy.split('; ').find((d) => d.startsWith(`${name} `) || d === name);

  it('every page says which commit the dashboard was built from, when the build recorded one', () => {
    const sha = '0a76f77e9fb4f661acd511df4ab7530f3874a97e';
    const before = process.env[PRODUCT.setting('BUILD_COMMIT')];
    try {
      process.env[PRODUCT.setting('BUILD_COMMIT')] = sha;
      expect(proxy(req('/login')).headers.get(BUILD_COMMIT_HEADER)).toBe(sha);
      expect(proxy(req('/projects', { cookie: VALID })).headers.get(BUILD_COMMIT_HEADER)).toBe(sha);
      // Nothing recorded, or something that is not a commit: no header
      delete process.env[PRODUCT.setting('BUILD_COMMIT')];
      expect(proxy(req('/login')).headers.get(BUILD_COMMIT_HEADER)).toBeNull();
      process.env[PRODUCT.setting('BUILD_COMMIT')] = 'main';
      expect(proxy(req('/login')).headers.get(BUILD_COMMIT_HEADER)).toBeNull();
    } finally {
      if (before === undefined) delete process.env[PRODUCT.setting('BUILD_COMMIT')];
      else process.env[PRODUCT.setting('BUILD_COMMIT')] = before;
    }
  });

  it('every page gets a policy with a nonce of its own, signed in or not; the renderer is told the same nonce', () => {
    const pages = [proxy(req('/', { cookie: VALID })), proxy(req('/projects/web/findings', { cookie: VALID })), proxy(req('/login')), proxy(req('/link'))];
    const nonces = pages.map((res) => {
      const policy = policyOf(res)!;
      const nonce = /'nonce-([A-Za-z0-9+/=]{24})'/.exec(directive(policy, 'script-src')!)![1]!;
      // What Next.js hands the renderer as request headers: it puts this nonce on the scripts it writes
      expect(res.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
      expect(res.headers.get('x-middleware-request-content-security-policy')).toBe(policy);
      return nonce;
    });
    expect(new Set(nonces).size).toBe(pages.length);
  });

  it('runs only scripts that carry the nonce: no inline scripts, no eval, nothing from another origin', () => {
    const policy = policyOf(proxy(req('/', { cookie: VALID })))!;
    const scripts = directive(policy, 'script-src')!;
    expect(scripts).toMatch(/^script-src 'self' 'nonce-[^']+' 'strict-dynamic'$/);
    expect(directive(policy, 'style-src')).toMatch(/^style-src 'self' 'nonce-[^']+'$/);
    expect(directive(policy, 'default-src')).toBe("default-src 'self'");
    expect(directive(policy, 'object-src')).toBe("object-src 'none'");
    expect(directive(policy, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(policy, 'form-action')).toBe("form-action 'self'");
    expect(directive(policy, 'frame-ancestors')).toBe("frame-ancestors 'none'");
  });

  it('lets the page reach this dashboard and the event stream, and nothing else', () => {
    const saved = { ws: process.env[PRODUCT.setting('WS_URL')], api: process.env.NEXT_PUBLIC_API_URL };
    try {
      process.env[PRODUCT.setting('WS_URL')] = 'wss://api.example.com/ws';
      expect(directive(policyOf(proxy(req('/', { cookie: VALID })))!, 'connect-src')).toBe("connect-src 'self' wss://api.example.com");
    } finally {
      if (saved.ws === undefined) delete process.env[PRODUCT.setting('WS_URL')]; else process.env[PRODUCT.setting('WS_URL')] = saved.ws;
    }
    expect(socketSource({ [PRODUCT.setting('WS_URL')]: 'wss://api.example.com:8443/ws', NEXT_PUBLIC_API_URL: 'http://server:3000' })).toBe('wss://api.example.com:8443');
    expect(socketSource({ NEXT_PUBLIC_API_URL: 'https://api.example.com' })).toBe('wss://api.example.com');
    expect(socketSource({ NEXT_PUBLIC_API_URL: 'http://server:3000' })).toBe('ws://server:3000');
    expect(socketSource({})).toBe('ws://localhost:3000');
    expect(socketSource({ [PRODUCT.setting('WS_URL')]: 'not an address' })).toBeNull();
    expect(socketSource({ [PRODUCT.setting('WS_URL')]: 'javascript:alert(1)' })).toBeNull();
    expect(contentSecurityPolicy('n', { https: true, socket: null })).toContain("connect-src 'self';");
  });

  it('upgrades insecure requests only where the page itself came over https', () => {
    const https = new NextRequest(new URL('/', 'http://dash.local'), { headers: { cookie: `${SESSION_COOKIE}=${VALID}`, 'x-forwarded-proto': 'https' } });
    expect(policyOf(proxy(https))).toMatch(/; upgrade-insecure-requests$/);
    expect(policyOf(proxy(req('/', { cookie: VALID })))).not.toContain('upgrade-insecure-requests');
  });

  it('development alone may evaluate strings and inject styles as they change', () => {
    const dev = contentSecurityPolicy('n', { https: false, development: true, socket: null });
    expect(dev).toContain("script-src 'self' 'nonce-n' 'strict-dynamic' 'unsafe-eval'");
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
    const production = contentSecurityPolicy('n', { https: false, development: false, socket: null });
    expect(production).not.toContain('unsafe-eval');
    expect(directive(production, 'script-src')).not.toContain('unsafe-inline');
  });

  it('a redirect to the login page and an API answer carry none: they are not pages', () => {
    expect(policyOf(proxy(req('/findings')))).toBeNull();
    expect(policyOf(proxy(req('/api/auth/session')))).toBeNull();
  });
});

describe('strict transport security (next.config.ts)', () => {
  it('says to come back over https only when the request was https, and for this host alone', async () => {
    const secure = (await nextConfig.headers!()).find((r) => r.has)!;
    expect(secure.source).toBe('/(.*)');
    expect(secure.has).toEqual([{ type: 'header', key: 'x-forwarded-proto', value: 'https' }]);
    expect(secure.headers).toEqual([{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]);
  });
});
