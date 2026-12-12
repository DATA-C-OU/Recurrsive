/**
 * Signing in through SSO, end to end on the real server: a login page learns
 * the providers, starts a sign-in, the identity provider's signed assertion
 * comes back through the browser, and the dashboard collects the session with
 * a one-time code. Assertions carry real XML signatures (helpers/saml-idp);
 * nothing of the server is replaced.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { createUser, findUserByEmail, listUsers, updateUser } from '../middleware/users.js';
import { store } from '../store.js';
import { SSO_CODE_TTL_MS } from '../routes/sso.js';
import { ATTACKER_KEY, IDP_CERT, IDP_ENTITY, IDP_KEY, b64, buildResponse, signAssertion } from './helpers/saml-idp.js';
import type { SSOConfig } from '../sso/saml.js';
import { inflateRawSync } from 'node:zlib';
import { signIn as signInAs } from './helpers/sign-in.js';

let app: FastifyInstance;
const admin = { authorization: `Bearer ${(await signInAs('admin', 'sso-operator')).token}` };
const DASHBOARD = 'https://app.example.test';
const SERVER = 'https://api.example.test';
const STATE = 'st4te-of-the-browser-that-started';
const saved = { ...process.env };

/** What the provider is to the helpers that build its responses (they read the entity id and the provider id). */
const provider = (id: string): SSOConfig => ({ provider: id, entityId: IDP_ENTITY } as SSOConfig);

async function addProvider(id: string, extra: Record<string, unknown> = {}) {
  const res = await app.inject({
    method: 'PUT', url: `/api/v1/sso/providers/${id}`, headers: admin,
    payload: { displayName: 'Okta', entityId: IDP_ENTITY, ssoUrl: 'https://idp.example.test/sso', certificate: IDP_CERT, ...extra },
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json().data;
}

/** Start a sign-in as the dashboard does; returns the ID of the request the identity provider must answer. */
async function start(id: string, state = STATE): Promise<string> {
  const res = await app.inject({ method: 'GET', url: `/api/v1/sso/login/${id}?state=${state}` });
  expect(res.statusCode, res.body).toBe(200);
  const url = new URL(res.json().redirectUrl as string);
  expect(`${url.origin}${url.pathname}`).toBe('https://idp.example.test/sso');
  expect(url.searchParams.get('RelayState')).toBe(state);
  const xml = inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest')!, 'base64')).toString('utf8');
  return /ID="([^"]+)"/.exec(xml)![1]!;
}

/** The identity provider's answer, posted by the browser as a form. */
async function post(id: string, xml: string, relayState: string | null = STATE) {
  const form = new URLSearchParams({ SAMLResponse: b64(xml), ...(relayState ? { RelayState: relayState } : {}) });
  return app.inject({ method: 'POST', url: `/api/v1/sso/callback/${id}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: form.toString() });
}

async function signIn(id: string, options: Parameters<typeof buildResponse>[1] extends infer O ? Omit<O, 'inResponseTo'> : never = {}) {
  const inResponseTo = await start(id);
  return post(id, signAssertion(buildResponse(provider(id), { inResponseTo, ...options }), IDP_KEY));
}

const exchange = (code: string, state = STATE) =>
  app.inject({ method: 'POST', url: '/api/v1/sso/exchange', payload: { code, state }, remoteAddress: '203.0.113.9', headers: { 'user-agent': 'A browser' } });

const failure = (res: { statusCode: number; headers: Record<string, unknown> }) => {
  expect(res.statusCode).toBe(303);
  const to = new URL(String(res.headers['location']));
  expect(`${to.origin}${to.pathname}`).toBe(`${DASHBOARD}/login`);
  return to.searchParams.get('sso_error');
};

beforeAll(async () => {
  process.env['PUBLIC_URL'] = SERVER;
  process.env['CORS_ORIGIN'] = DASHBOARD;
  delete process.env['DASHBOARD_URL'];
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  process.env = saved;
});

describe('signing in through SSO', () => {
  it('a login page is told the providers by id and name, and nothing else; an admin is told what to enter at the identity provider', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/sso/public' })).json()).toEqual({ data: [], total: 0 });
    const created = await addProvider('okta', { groupRoleMapping: { 'platform-admins': 'admin' } });
    expect(created.serviceProvider).toEqual({
      acsUrl: `${SERVER}/api/v1/sso/callback/okta`, entityId: `${SERVER}/api/v1/sso/metadata/okta`, metadataUrl: `${SERVER}/api/v1/sso/metadata/okta`,
    });
    const offered = await app.inject({ method: 'GET', url: '/api/v1/sso/public' });
    expect(offered.json()).toEqual({ data: [{ id: 'okta', displayName: 'Okta' }], total: 1 });
    expect(offered.body).not.toContain('CERTIFICATE');

    const listed = await app.inject({ method: 'GET', url: '/api/v1/sso/providers', headers: admin });
    expect(listed.json().problem).toBeNull();
    expect(listed.json().data[0]).toMatchObject({ id: 'okta', groupRoleMapping: { 'platform-admins': 'admin' }, serviceProvider: { acsUrl: `${SERVER}/api/v1/sso/callback/okta` } });
    // Settings nothing reads are refused, not stored
    const unread = await app.inject({ method: 'PUT', url: '/api/v1/sso/providers/okta', headers: admin, payload: { allowedDomains: ['example.test'] } });
    expect(unread.statusCode).toBe(400);
  });

  it('an admin is told what to enter at the identity provider before the provider exists, as it will be once saved', async () => {
    const before = await app.inject({ method: 'GET', url: '/api/v1/sso/service-provider/entra-id', headers: admin });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({
      data: { acsUrl: `${SERVER}/api/v1/sso/callback/entra-id`, entityId: `${SERVER}/api/v1/sso/metadata/entra-id`, metadataUrl: `${SERVER}/api/v1/sso/metadata/entra-id` },
      problem: null,
    });
    const saved = await addProvider('entra-id');
    expect(saved.serviceProvider).toEqual(before.json().data);
    // an id the provider could not have is refused, and only an admin asks
    expect((await app.inject({ method: 'GET', url: '/api/v1/sso/service-provider/Bad_Id', headers: admin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/v1/sso/service-provider/okta' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/sso/providers/entra-id', headers: admin })).statusCode).toBeLessThan(300);
  });

  it('a verified assertion sends the browser to the dashboard with a code that gives the session once', async () => {
    const res = await signIn('okta', { email: 'Ada@Example.test' });
    expect(res.statusCode, res.body).toBe(303);
    const to = new URL(String(res.headers['location']));
    expect(`${to.origin}${to.pathname}`).toBe(`${DASHBOARD}/api/auth/sso/complete`);
    expect(to.searchParams.get('state')).toBe(STATE);
    const code = to.searchParams.get('code')!;
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    // Nothing that signs anyone in is stored or sent before the dashboard collects it
    expect(res.body).toBe('');
    expect(JSON.stringify(await store.all('sso_codes'))).not.toContain(code);

    const collected = await exchange(code);
    expect(collected.statusCode, collected.body).toBe(200);
    const { token, user } = collected.json().data;
    expect(user).toMatchObject({ email: 'Ada@Example.test', role: 'viewer' });
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.json().data).toMatchObject({ id: user.id, role: 'viewer' });
    // The session is the browser's: its address and agent, signed in through this provider
    const sessions = (await app.inject({ method: 'GET', url: '/api/v1/sso/sessions', headers: admin })).json().data;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ email: 'Ada@Example.test', provider: 'okta' });
    const own = (await app.inject({ method: 'GET', url: '/api/v1/auth/sessions', headers: { authorization: `Bearer ${token}` } })).json().data;
    expect(own[0]).toMatchObject({ ip_address: '203.0.113.9', user_agent: 'A browser', method: 'sso' });

    // The code worked once
    const again = await exchange(code);
    expect(again.statusCode).toBe(401);
    expect(again.json().code).toBe('SSO_CODE_INVALID');
    expect((await exchange('0'.repeat(64))).statusCode).toBe(401);
  });

  it('the code alone is not enough: it is collected only with the state the starting browser holds, and a wrong try spends it', async () => {
    const res = await signIn('okta', { email: 'ada@example.test' });
    const code = new URL(String(res.headers['location'])).searchParams.get('code')!;
    // Someone who saw the code in an address or a log, without the browser's cookie
    const thief = await exchange(code, 'a-state-the-thief-made-up');
    expect(thief.statusCode).toBe(401);
    expect(thief.json().code).toBe('SSO_CODE_INVALID');
    // ...and the code is spent: no second guess at the state
    expect((await exchange(code)).statusCode).toBe(401);
    // A sign-in is never started without a state, and an answer that carries none was not started here
    expect((await app.inject({ method: 'GET', url: '/api/v1/sso/login/okta' })).statusCode).toBe(400);
    const inResponseTo = await start('okta');
    expect(failure(await post('okta', signAssertion(buildResponse(provider('okta'), { inResponseTo }), IDP_KEY), null))).toBe('rejected');
  });

  it('of two requests with one code, one gets the session', async () => {
    const res = await signIn('okta', { email: 'ada@example.test' });
    const code = new URL(String(res.headers['location'])).searchParams.get('code')!;
    const both = await Promise.all([exchange(code), exchange(code)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  });

  it('a code not collected within a minute is worth nothing', async () => {
    const res = await signIn('okta', { email: 'ada@example.test' });
    const code = new URL(String(res.headers['location'])).searchParams.get('code')!;
    const [key, pending] = (await store.entries<{ expiresAt: string }>('sso_codes'))[0]!;
    expect(Date.parse(pending.expiresAt) - Date.now()).toBeLessThanOrEqual(SSO_CODE_TTL_MS);
    await store.set('sso_codes', key, { ...pending, expiresAt: new Date(Date.now() - 1).toISOString() });
    expect((await exchange(code)).statusCode).toBe(401);
    expect(await store.count('sso_codes')).toBe(0);
    // One that nobody collects is removed when the next sign-in is made
    await signIn('okta', { email: 'ada@example.test' });
    const [stale, left] = (await store.entries<{ expiresAt: string }>('sso_codes'))[0]!;
    await store.set('sso_codes', stale, { ...left, expiresAt: new Date(Date.now() - 1).toISOString() });
    const next = await signIn('okta', { email: 'ada@example.test' });
    expect(await store.count('sso_codes')).toBe(1);
    expect((await exchange(new URL(String(next.headers['location'])).searchParams.get('code')!)).statusCode).toBe(200);
  });

  it('the same person signs in to the same account again; a mapped group changes the role, a default does not', async () => {
    const ada = (await findUserByEmail('ada@example.test'))!;
    expect((await listUsers()).filter((u) => u.email.toLowerCase() === 'ada@example.test')).toHaveLength(1);
    // An admin here made her an analyst: the provider's default role (viewer) does not undo it at the next sign-in
    await updateUser(ada.id, { role: 'analyst' });
    const plain = await signIn('okta', { email: 'ada@example.test' });
    const one = (await exchange(new URL(String(plain.headers['location'])).searchParams.get('code')!)).json().data;
    expect(one.user).toMatchObject({ id: ada.id, role: 'analyst' });
    // A group the provider maps to a role is the provider's word
    const mapped = await signIn('okta', { email: 'ada@example.test', groups: ['platform-admins'] });
    const two = (await exchange(new URL(String(mapped.headers['location'])).searchParams.get('code')!)).json().data;
    expect(two.user).toMatchObject({ id: ada.id, role: 'admin' });
    // A changed role takes effect now, as an admin's change does: her session from before is over, and cannot
    // be refreshed into anything; the sign-in that changed it holds the one session with the new role
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: bearer(one.token) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: bearer(one.token) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: bearer(two.token) })).json().data).toMatchObject({ id: ada.id, role: 'admin' });
    // signing in again with the same role ends nothing
    const same = await signIn('okta', { email: 'ada@example.test', groups: ['platform-admins'] });
    expect((await exchange(new URL(String(same.headers['location'])).searchParams.get('code')!)).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: bearer(two.token) })).statusCode).toBe(200);
  });

  it('reads the email and groups under the names identity providers use by default', async () => {
    await addProvider('entra', { displayName: 'Entra ID', groupRoleMapping: { 'a1b2-analysts': 'analyst' } });
    const res = await signIn('entra', {
      email: 'grace@example.test', nameId: 'opaque-7f3a9c',
      emailAttribute: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
      groupsAttribute: 'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups', groups: ['a1b2-analysts'],
    });
    expect(res.statusCode, res.body).toBe(303);
    const { user } = (await exchange(new URL(String(res.headers['location'])).searchParams.get('code')!)).json().data;
    expect(user).toMatchObject({ email: 'grace@example.test', role: 'analyst' });
  });
});

describe('a sign-in that does not complete sends the browser to the login page with the reason', () => {
  it('rejected: an assertion signed by another key, unsigned, replayed, or answering no request of ours', async () => {
    const forged = await start('okta');
    expect(failure(await post('okta', signAssertion(buildResponse(provider('okta'), { inResponseTo: forged }), ATTACKER_KEY)))).toBe('rejected');
    const unsigned = await start('okta');
    expect(failure(await post('okta', buildResponse(provider('okta'), { inResponseTo: unsigned })))).toBe('rejected');
    expect(failure(await post('okta', signAssertion(buildResponse(provider('okta'), { inResponseTo: '_never-issued' }), IDP_KEY)))).toBe('rejected');
    const once = await start('okta');
    const xml = signAssertion(buildResponse(provider('okta'), { inResponseTo: once, email: 'replay@example.test' }), IDP_KEY);
    expect((await post('okta', xml)).headers['location']).toContain('/api/auth/sso/complete?code=');
    expect(failure(await post('okta', xml))).toBe('rejected');
    // No reason carries the assertion's content or the server's error text
    const res = await post('okta', 'not even base64 xml');
    expect(String(res.headers['location'])).toBe(`${DASHBOARD}/login?sso_error=rejected&sso_provider=Okta`);
  });

  it('no_email: the assertion names nobody', async () => {
    expect(failure(await signIn('okta', { nameId: 'opaque-7f3a9c', emailAttribute: null }))).toBe('no_email');
    expect(await findUserByEmail('opaque-7f3a9c')).toBeUndefined();
  });

  it('conflict: the email belongs to an account that signs in with a password', async () => {
    await createUser({ username: 'linus', email: 'linus@example.test', password: 'A-long-enough-passw0rd!', role: 'admin' });
    expect(failure(await signIn('okta', { email: 'Linus@example.test', groups: ['platform-admins'] }))).toBe('conflict');
    expect(await findUserByEmail('linus@example.test')).toMatchObject({ username: 'linus', authMethod: 'local' });
  });

  it('no_account: provisioning is off and the person has no account; disabled: the account is disabled here', async () => {
    await addProvider('closed', { displayName: 'Closed', autoProvision: false });
    expect(failure(await signIn('closed', { email: 'nobody@example.test' }))).toBe('no_account');
    expect(await findUserByEmail('nobody@example.test')).toBeUndefined();

    const ada = (await findUserByEmail('ada@example.test'))!;
    const pending = await signIn('okta', { email: 'ada@example.test' });
    await updateUser(ada.id, { role: 'viewer' }); // not the last admin
    await updateUser(ada.id, { status: 'disabled' });
    // Disabled between the assertion and the collection: the code gives nothing
    expect((await exchange(new URL(String(pending.headers['location'])).searchParams.get('code')!)).statusCode).toBe(403);
    expect(failure(await signIn('okta', { email: 'ada@example.test', groups: ['platform-admins'] }))).toBe('disabled');
    expect(await findUserByEmail('ada@example.test')).toMatchObject({ status: 'disabled', role: 'viewer' });
  });
});

describe('without the addresses SSO needs', () => {
  it('offers no provider and starts no sign-in that could not come back', async () => {
    const cors = process.env['CORS_ORIGIN'];
    process.env['CORS_ORIGIN'] = `${DASHBOARD},https://other.example.test`; // two origins: which is the dashboard?
    try {
      expect((await app.inject({ method: 'GET', url: '/api/v1/sso/public' })).json()).toEqual({ data: [], total: 0 });
      const started = await app.inject({ method: 'GET', url: `/api/v1/sso/login/okta?state=${STATE}` });
      expect(started.statusCode).toBe(503);
      expect(started.json().message).toContain('DASHBOARD_URL');
      const listed = await app.inject({ method: 'GET', url: '/api/v1/sso/providers', headers: admin });
      expect(listed.json().problem).toContain('DASHBOARD_URL');
      // Naming the dashboard settles it
      process.env['DASHBOARD_URL'] = DASHBOARD;
      expect((await app.inject({ method: 'GET', url: '/api/v1/sso/public' })).json().total).toBe(3);
    } finally {
      process.env['CORS_ORIGIN'] = cors;
      delete process.env['DASHBOARD_URL'];
    }
  });
});
