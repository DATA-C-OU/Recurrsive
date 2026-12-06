// @vitest-environment node
/**
 * The /api/v1 proxy route turns the HttpOnly cookie into a Bearer token,
 * never forwards browser cookies, and refuses cross-site writes. The page
 * gate (proxy.ts) redirects when the cookie is missing or expired.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../../app/api/v1/[...path]/route';
import { proxy } from '../../proxy';
import { SESSION_COOKIE } from '../../lib/server/session';

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

function token(exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', role: 'admin', exp })}.sig`;
}
const VALID = token(Math.floor(Date.now() / 1000) + 3600);
const EXPIRED = token(Math.floor(Date.now() / 1000) - 10);

function req(url: string, init: { method?: string; cookie?: string; site?: string; body?: unknown; auth?: string; lastProject?: string } = {}) {
  const headers = new Headers({ 'sec-fetch-site': init.site ?? 'same-origin' });
  if (init.cookie) headers.set('cookie', `${SESSION_COOKIE}=${init.cookie}; other=1${init.lastProject ? `; recurrsive_project=${init.lastProject}` : ''}`);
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

  it('bounds every request and answers 504 when the server does not answer in time', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    const res = await GET(req('/api/v1/findings', { cookie: VALID }), params('findings'));
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
    expect(res.status).toBe(504);
    expect(await res.json()).toMatchObject({ error: 'Gateway Timeout', message: 'The Recurrsive API server did not answer within 60 s.' });
  });
});

describe('page gate (proxy.ts)', () => {
  it('lets a request with a usable session through', () => {
    expect(proxy(req('/', { cookie: VALID })).headers.get('location')).toBeNull();
    expect(proxy(req('/projects/web/findings', { cookie: VALID })).headers.get('location')).toBeNull();
  });

  it("sends an old address to the same page of the last project opened, or to the projects", () => {
    const at = (url: string, lastProject?: string) => {
      const location = proxy(req(url, { cookie: VALID, ...(lastProject ? { lastProject } : {}) })).headers.get('location');
      return location ? location.replace('http://dash.local', '') : null;
    };
    expect(at('/findings?severity=high', 'web')).toBe('/projects/web/findings?severity=high');
    expect(at('/opportunities/opp-1', 'web')).toBe('/projects/web/opportunities/opp-1');
    expect(at('/timeline', 'web')).toBe('/projects/web/history');
    expect(at('/comparisons', 'web')).toBe('/projects/web/history?tab=compare');
    expect(at('/analytics', 'web')).toBe('/projects/web/health?tab=runs');
    expect(at('/search?q=auth', 'web')).toBe('/projects/web/system-map?q=auth&tab=search');
    expect(at('/findings')).toBe('/');
    expect(at('/projects')).toBe('/');
    // a cookie that is not a slug is not an address to go to
    expect(at('/findings', '..%2F..%2Fevil')).toBe('/');
    // workspace pages stay where they are
    expect(at('/rules', 'web')).toBeNull();
    expect(at('/settings', 'web')).toBeNull();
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
    expect(proxy(req('/invite/abc')).headers.get('location')).toBeNull();
    expect(proxy(req('/api/auth/session')).headers.get('location')).toBeNull();
  });
});
