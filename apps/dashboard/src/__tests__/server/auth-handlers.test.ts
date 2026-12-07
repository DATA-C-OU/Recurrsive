// @vitest-environment node
/**
 * Route handlers for the HttpOnly session cookie: login/setup/invite set it
 * and keep the token out of the browser, logout revokes the server session,
 * /api/auth/session validates it, and the WebSocket token is same-origin only.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { currentSession, exchangeCredentials, logout, websocketToken } from '../../lib/server/auth-handlers';
import { SESSION_COOKIE } from '../../lib/server/session';

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

/** A JWT-shaped token (unsigned; the dashboard never verifies, the server does). */
function token(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`;
}
const TOKEN = token({ sub: 'user-admin', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 });

function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; site?: string | null; url?: string; headers?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers(init.headers);
  if (init.site !== null) headers.set('sec-fetch-site', init.site ?? 'same-origin');
  if (init.cookie) headers.set('cookie', `${SESSION_COOKIE}=${init.cookie}`);
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  return new NextRequest(new URL(path, init.url ?? 'http://dash.local'), {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

function upstream(body: unknown, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('exchangeCredentials (login, setup, invite acceptance)', () => {
  beforeEach(() => fetchMock.mockReset());

  it('sets an HttpOnly, SameSite=Lax cookie and does not return the token', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ data: { token: TOKEN, user: { id: 'user-admin', username: 'admin', role: 'admin' } } }));
    const res = await exchangeCredentials(req('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin' } }), '/api/v1/auth/login');

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ data: { user: { id: 'user-admin', username: 'admin', role: 'admin' } } });
    expect(JSON.stringify(body)).not.toContain(TOKEN);

    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${SESSION_COOKIE}=${TOKEN}`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/auth\/login$/);
    expect(JSON.parse(init.body)).toEqual({ username: 'admin', password: 'admin' });
  });

  it('marks the cookie Secure behind HTTPS', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ data: { token: TOKEN, user: null } }));
    const res = await exchangeCredentials(
      req('/api/auth/login', { method: 'POST', body: {}, headers: { 'x-forwarded-proto': 'https' } }),
      '/api/v1/auth/login',
    );
    expect(res.headers.get('set-cookie')).toMatch(/Secure/i);
  });

  it("passes the server's status and message through on failure, without a cookie", async () => {
    fetchMock.mockResolvedValueOnce(upstream({ error: 'Unauthorized', message: 'Invalid username or password' }, 401));
    const res = await exchangeCredentials(req('/api/auth/login', { method: 'POST', body: {} }), '/api/v1/auth/login');
    expect(res.status).toBe(401);
    expect((await res.json()).message).toBe('Invalid username or password');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('refuses cross-site requests without calling the server', async () => {
    const res = await exchangeCredentials(req('/api/auth/login', { method: 'POST', body: {}, site: 'cross-site' }), '/api/v1/auth/login');
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports an unreachable server as 502 with the reason', async () => {
    fetchMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    const res = await exchangeCredentials(req('/api/auth/setup', { method: 'POST', body: {} }), '/api/v1/setup');
    expect(res.status).toBe(502);
    expect((await res.json()).message).toContain('ECONNREFUSED');
  });
});

describe('logout', () => {
  beforeEach(() => fetchMock.mockReset());

  it('revokes the session on the server with the cookie token and clears the cookie', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const res = await logout(req('/api/auth/logout', { method: 'POST', cookie: TOKEN }));

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/auth\/logout$/);
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);

    expect(await res.json()).toEqual({ data: { revoked: true, message: null } });
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${SESSION_COOKIE}=;.*Max-Age=0`, 'i'));
  });

  it('still clears the cookie but says so when the server could not revoke', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ error: 'Internal', message: 'store unavailable' }, 500));
    const res = await logout(req('/api/auth/logout', { method: 'POST', cookie: TOKEN }));
    expect(await res.json()).toEqual({ data: { revoked: false, message: 'store unavailable' } });
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
  });
});

describe('currentSession', () => {
  beforeEach(() => fetchMock.mockReset());

  it('returns null without a cookie and does not call the server', async () => {
    const res = await currentSession(req('/api/auth/session'));
    expect(await res.json()).toEqual({ data: { user: null } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns the user from /api/v1/auth/me', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ data: { id: 'user-admin', username: 'admin', role: 'admin' } }));
    const res = await currentSession(req('/api/auth/session', { cookie: TOKEN }));
    expect((await res.json()).data.user.username).toBe('admin');
    expect(fetchMock.mock.calls[0]![1].headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('clears a revoked session (server 401)', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ error: 'Unauthorized', message: 'Session revoked' }, 401));
    const res = await currentSession(req('/api/auth/session', { cookie: TOKEN }));
    expect(await res.json()).toEqual({ data: { user: null } });
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/i);
  });
});

describe('websocketToken', () => {
  it('returns the token to same-origin requests', async () => {
    const res = websocketToken(req('/api/auth/ws-token', { cookie: TOKEN }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { token: TOKEN, url: null } });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('returns the runtime socket URL when configured', async () => {
    process.env.RECURRSIVE_WS_URL = 'wss://api.example.com/ws';
    try {
      const res = websocketToken(req('/api/auth/ws-token', { cookie: TOKEN }));
      expect((await res.json()).data.url).toBe('wss://api.example.com/ws');
    } finally {
      delete process.env.RECURRSIVE_WS_URL;
    }
  });

  it('refuses cross-site requests', () => {
    expect(websocketToken(req('/api/auth/ws-token', { cookie: TOKEN, site: 'cross-site' })).status).toBe(403);
    expect(websocketToken(req('/api/auth/ws-token', { cookie: TOKEN, site: 'same-site' })).status).toBe(403);
  });

  it('falls back to Origin when Sec-Fetch-Site is absent', () => {
    const same = req('/api/auth/ws-token', { cookie: TOKEN, site: null, headers: { origin: 'http://dash.local', host: 'dash.local' } });
    const other = req('/api/auth/ws-token', { cookie: TOKEN, site: null, headers: { origin: 'http://evil.example', host: 'dash.local' } });
    const none = req('/api/auth/ws-token', { cookie: TOKEN, site: null, headers: { host: 'dash.local' } });
    expect(websocketToken(same).status).toBe(200);
    expect(websocketToken(other).status).toBe(403);
    expect(websocketToken(none).status).toBe(403);
  });

  it('answers 401 without a session', () => {
    expect(websocketToken(req('/api/auth/ws-token')).status).toBe(401);
  });
});
