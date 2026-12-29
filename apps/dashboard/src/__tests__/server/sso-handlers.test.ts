// @vitest-environment node
/**
 * Signing in through an identity provider, the dashboard's part: starting
 * sends the browser there and remembers it; completing gives the session to
 * the browser that started, and to no other. Only fetch (the API server) is
 * replaced.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { completeSso, startSso } from '../../lib/server/auth-handlers';
import { SESSION_COOKIE } from '../../lib/server/session';
import { fetchMock } from '../fixtures';
import { PRODUCT } from '@/lib/product';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', role: 'viewer', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const CODE = 'c0de'.repeat(16);
const IDP = 'https://idp.example.test/sso?SAMLRequest=abc';

function req(path: string, cookies: Record<string, string> = {}): NextRequest {
  const headers = new Headers({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'app.example.test', 'user-agent': 'A browser', 'x-forwarded-for': '203.0.113.9' });
  if (Object.keys(cookies).length > 0) headers.set('cookie', Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; '));
  return new NextRequest(new URL(path, 'http://dashboard:3100'), { headers });
}
const upstream = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const cookiesSet = (res: Response): Record<string, string> =>
  Object.fromEntries(res.headers.getSetCookie().map((c) => [c.split('=')[0]!, c]));
const stateOf = (res: Response) => new RegExp(`${PRODUCT.id}_sso_state=([^;]+)`).exec(res.headers.getSetCookie().join('\n'))![1]!;

beforeEach(() => fetchMock.mockReset());

describe('starting a sign-in', () => {
  it('sends the browser to the identity provider and remembers it and where it was going', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ redirectUrl: IDP, provider: 'okta' }));
    const res = await startSso(req('/api/auth/sso/okta/start?redirect=%2Fprojects%2Fweb'), 'okta');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(IDP);

    const set = cookiesSet(res);
    const state = stateOf(res);
    expect(state).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(set[`${PRODUCT.id}_sso_state`]).toMatch(/HttpOnly/i);
    expect(set[`${PRODUCT.id}_sso_state`]).toMatch(/Secure/i);
    expect(set[`${PRODUCT.id}_sso_state`]).toMatch(/SameSite=lax/i);
    expect(set[`${PRODUCT.id}_sso_redirect`]).toContain(`${PRODUCT.id}_sso_redirect=%2Fprojects%2Fweb`);
    // The same value goes round through the identity provider
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(new RegExp(`/api/v1/sso/login/okta\\?state=${state}$`));
    expect(init.headers).toMatchObject({ 'user-agent': 'A browser', 'x-forwarded-for': '203.0.113.9' });
  });

  it('never remembers a destination on another site', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ redirectUrl: IDP }));
    const res = await startSso(req('/api/auth/sso/okta/start?redirect=https%3A%2F%2Fevil.example%2F'), 'okta');
    expect(cookiesSet(res)[`${PRODUCT.id}_sso_redirect`]).toContain(`${PRODUCT.id}_sso_redirect=%2F;`);
  });

  it('goes back to the login page with the reason when it cannot start', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ error: 'Not Found' }, 404));
    const gone = await startSso(req('/api/auth/sso/old/start'), 'old');
    expect(gone.status).toBe(303);
    expect(gone.headers.get('location')).toBe('https://app.example.test/login?sso_error=unknown_provider');

    fetchMock.mockResolvedValueOnce(upstream({ message: 'SSO requires PUBLIC_URL' }, 503));
    expect((await startSso(req('/api/auth/sso/okta/start'), 'okta')).headers.get('location')).toBe('https://app.example.test/login?sso_error=unavailable');
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await startSso(req('/api/auth/sso/okta/start'), 'okta')).headers.get('location')).toBe('https://app.example.test/login?sso_error=unavailable');
    // Only an http(s) address is somewhere to send a browser
    fetchMock.mockResolvedValueOnce(upstream({ redirectUrl: 'javascript:alert(1)' }));
    expect((await startSso(req('/api/auth/sso/okta/start'), 'okta')).headers.get('location')).toBe('https://app.example.test/login?sso_error=unavailable');
  });
});

describe('completing a sign-in', () => {
  const started = { [`${PRODUCT.id}_sso_state`]: 'the-state-this-browser-was-given', [`${PRODUCT.id}_sso_redirect`]: '%2Fprojects%2Fweb' };

  it('for the browser that started: exchanges the code once, keeps the session in the HttpOnly cookie and goes where it was going', async () => {
    fetchMock.mockResolvedValueOnce(upstream({ data: { token: TOKEN, user: { id: 'u1', role: 'viewer' } } }));
    const res = await completeSso(req(`/api/auth/sso/complete?code=${CODE}&state=the-state-this-browser-was-given`, started));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://app.example.test/projects/web');

    const set = cookiesSet(res);
    expect(set[SESSION_COOKIE]).toContain(`${SESSION_COOKIE}=${TOKEN}`);
    expect(set[SESSION_COOKIE]).toMatch(/HttpOnly/i);
    expect(set[SESSION_COOKIE]).toMatch(/Secure/i);
    // The state is spent
    expect(set[`${PRODUCT.id}_sso_state`]).toMatch(/Max-Age=0/i);
    expect(set[`${PRODUCT.id}_sso_redirect`]).toMatch(/Max-Age=0/i);
    // The token is in no address and no body
    expect(res.headers.get('location')).not.toContain(TOKEN);
    expect(await res.text()).not.toContain(TOKEN);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/sso\/exchange$/);
    expect(JSON.parse(init.body)).toEqual({ code: CODE, state: 'the-state-this-browser-was-given' });
    expect(init.headers).toMatchObject({ 'user-agent': 'A browser', 'x-forwarded-for': '203.0.113.9' });
  });

  it('for any other browser: nothing is exchanged', async () => {
    const refused = [
      await completeSso(req(`/api/auth/sso/complete?code=${CODE}&state=the-state-this-browser-was-given`)), // no cookie: a link made from someone else's sign-in
      await completeSso(req(`/api/auth/sso/complete?code=${CODE}&state=another-state`, started)),
      await completeSso(req(`/api/auth/sso/complete?code=${CODE}`, started)),
      await completeSso(req('/api/auth/sso/complete?code=not-a-code&state=the-state-this-browser-was-given', started)),
    ];
    for (const res of refused) {
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('https://app.example.test/login?sso_error=expired');
      expect(cookiesSet(res)[SESSION_COOKIE]).toBeUndefined();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says why when the code is spent, the account is disabled or the server cannot be reached', async () => {
    const complete = () => completeSso(req(`/api/auth/sso/complete?code=${CODE}&state=the-state-this-browser-was-given`, started));
    fetchMock.mockResolvedValueOnce(upstream({ code: 'SSO_CODE_INVALID' }, 401));
    expect((await complete()).headers.get('location')).toBe('https://app.example.test/login?sso_error=expired');
    fetchMock.mockResolvedValueOnce(upstream({ message: `This account is disabled in ${PRODUCT.name}.` }, 403));
    expect((await complete()).headers.get('location')).toBe('https://app.example.test/login?sso_error=disabled');
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    const down = await complete();
    expect(down.headers.get('location')).toBe('https://app.example.test/login?sso_error=unavailable');
    expect(cookiesSet(down)[SESSION_COOKIE]).toBeUndefined();
  });
});
