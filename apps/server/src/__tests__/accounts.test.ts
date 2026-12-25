/**
 * The rules accounts keep, on the real server and store: one email one
 * account (whatever its case), a conflict is a 409 that says why, somebody
 * can always administer the server, an account that signs in through SSO has
 * no password, an assertion never takes over or doubles an account, and
 * deleting an account ends its sessions, revokes its keys and frees its
 * names.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { AccountConflictError, createUser, deleteUser, findOrCreateSSOUser, findUserByEmail, findUserById, findUserByUsername, listUsers, setPassword, updateUser } from '../middleware/users.js';
import { clearLoginThrottle } from '../middleware/login-throttle.js';
import { activeSession, startSession } from '../middleware/sessions.js';
import { issueSessionToken } from '../middleware/auth.js';
import { store } from '../store.js';
import type { SSOConfig } from '../sso/saml.js';
import { signIn } from './helpers/sign-in.js';

let app: FastifyInstance;
const PASSWORD = 'A-long-enough-passw0rd!';
/** The admin who administers the accounts in these tests, signed in (signed in again when a change ends its sessions). */
let operator = (await signIn('admin', 'accounts-operator')).headers;
const as = (token: string) => ({ authorization: `Bearer ${token}` });

async function login(username: string, password = PASSWORD) {
  clearLoginThrottle();
  return app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password } });
}

async function tokenOf(username: string): Promise<string> {
  const res = await login(username);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data.token as string;
}

/** The token of an invitation for an address, and what its holder gets by using it. */
const invite = async (email: string) => (await app.inject({ method: 'POST', url: '/api/v1/invites', headers: operator, payload: { email, role: 'viewer' } })).json().data.token as string;
const join = (token: string, username: string) => app.inject({ method: 'POST', url: '/api/v1/links/use', payload: { token, username, password: PASSWORD } });

const put = (id: string, payload: Record<string, unknown>, headers = operator) =>
  app.inject({ method: 'PUT', url: `/api/v1/users/${id}`, headers, payload });
const del = (id: string, headers = operator) => app.inject({ method: 'DELETE', url: `/api/v1/users/${id}`, headers });

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('one email, one account', () => {
  it('refuses a second account for an email with 409, whatever its case', async () => {
    const first = await join(await invite('Ada.Lovelace@example.com'), 'ada');
    expect(first.statusCode, first.body).toBe(201);

    const again = await app.inject({ method: 'POST', url: '/api/v1/invites', headers: operator, payload: { email: 'ada.lovelace@EXAMPLE.com', role: 'viewer' } });
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json()).toMatchObject({ code: 'EMAIL_TAKEN' });
    await expect(createUser({ username: 'ada2', email: 'ada.lovelace@EXAMPLE.com', password: PASSWORD })).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
    // The refused attempt left nothing behind: the username it asked for is still free
    const retry = await join(await invite('ada2@example.com'), 'ada2');
    expect(retry.statusCode, retry.body).toBe(201);

    expect((await findUserByEmail('ADA.LOVELACE@example.com'))?.username).toBe('ada');
    // Signing in by email does not depend on its case either
    expect((await login('ada.lovelace@example.com')).statusCode).toBe(200);
  });

  it('answers a taken username or email on update with 409, and changes nothing', async () => {
    const grace = await createUser({ username: 'grace', email: 'grace@example.com', password: PASSWORD, role: 'viewer' });
    const name = await put(grace.id, { username: 'ada' });
    expect(name.statusCode, name.body).toBe(409);
    expect(name.json()).toMatchObject({ code: 'USERNAME_TAKEN' });
    const email = await put(grace.id, { email: 'ADA.lovelace@example.com' });
    expect(email.statusCode, email.body).toBe(409);
    expect(email.json()).toMatchObject({ code: 'EMAIL_TAKEN' });
    expect(await findUserById(grace.id)).toMatchObject({ username: 'grace', email: 'grace@example.com' });

    // A new username with a taken email: refused whole, and the username it would have taken stays free
    const both = await put(grace.id, { username: 'grace-hopper', email: 'ada.lovelace@example.com' });
    expect(both.statusCode, both.body).toBe(409);
    expect(both.json()).toMatchObject({ code: 'EMAIL_TAKEN' });
    expect(await findUserById(grace.id)).toMatchObject({ username: 'grace', email: 'grace@example.com' });
    const other = await createUser({ username: 'grace-hopper', email: 'hopper@example.com', password: PASSWORD, role: 'viewer' });
    expect(other.username).toBe('grace-hopper');

    // An account may change the case of its own email
    const recase = await put(grace.id, { email: 'Grace@Example.com' });
    expect(recase.statusCode, recase.body).toBe(200);
    expect((await findUserByEmail('grace@example.com'))?.id).toBe(grace.id);
  });
});

describe('somebody can always administer the server', () => {
  it('refuses to demote, disable or delete the only active admin', async () => {
    // The rule is the accounts', for every caller (the API, an SSO sign-in that maps roles): with the operator
    // disabled, root is the only active admin
    const root = await createUser({ username: 'root', email: 'root@example.com', password: PASSWORD, role: 'admin' });
    const operatorId = (await findUserByUsername('accounts-operator'))!.id;
    await updateUser(operatorId, { status: 'disabled' });
    expect((await listUsers()).filter((u) => u.role === 'admin' && u.status === 'active').map((u) => u.username)).toEqual(['root']);

    for (const attempt of [() => updateUser(root.id, { role: 'analyst' }), () => updateUser(root.id, { status: 'disabled' }), () => deleteUser(root.id)]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'LAST_ADMIN', message: expect.stringContaining('root is the only active admin') });
    }
    expect(await findUserById(root.id)).toMatchObject({ role: 'admin', status: 'active' });
    // Signed in, root reaches the rule about its own account first
    const mine = as(await tokenOf('root'));
    expect((await put(root.id, { role: 'analyst' }, mine)).json()).toMatchObject({ code: 'OWN_ACCOUNT' });

    // With a second admin, the first can step down, and then the second is the only one
    const second = await createUser({ username: 'root2', email: 'root2@example.com', password: PASSWORD, role: 'admin' });
    expect((await put(root.id, { role: 'analyst' }, as(await tokenOf('root2')))).statusCode).toBe(200);
    await expect(updateUser(second.id, { status: 'disabled' })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    await updateUser(root.id, { role: 'admin' });
    await updateUser(operatorId, { status: 'active' });
    operator = (await signIn('admin', 'accounts-operator')).headers;
  });

  it('refuses an admin lowering, disabling or deleting their own account; another admin can', async () => {
    const root = (await listUsers()).find((u) => u.username === 'root')!;
    const mine = as(await tokenOf('root'));
    for (const res of [await put(root.id, { role: 'viewer' }, mine), await put(root.id, { status: 'disabled' }, mine), await del(root.id, mine)]) {
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toMatchObject({ code: 'OWN_ACCOUNT' });
    }
    // Their own name is theirs to change
    expect((await put(root.id, { displayName: 'Root' }, mine)).statusCode).toBe(200);
    // Another admin lowers it
    expect((await put(root.id, { role: 'viewer' })).statusCode).toBe(200);
    expect((await put(root.id, { role: 'admin' })).statusCode).toBe(200);
  });
});

describe('deleting an account', () => {
  it('ends its sessions, revokes its API keys and frees its username and email', async () => {
    const leaver = await createUser({ username: 'leaver', email: 'leaver@example.com', password: PASSWORD, role: 'analyst' });
    const token = await tokenOf('leaver');
    const key = (await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: as(token), payload: { name: 'ci' } })).json().data.key as string;
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } })).statusCode).toBe(200);

    const res = await del(leaver.id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ data: { id: leaver.id }, message: 'User deleted' });

    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: as(token) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } })).statusCode).toBe(401);
    expect((await login('leaver')).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: `/api/v1/users/${leaver.id}`, headers: operator })).statusCode).toBe(404);
    expect((await listUsers()).some((u) => u.id === leaver.id)).toBe(false);

    // The same person can be given an account again
    const back = await join(await invite('leaver@example.com'), 'leaver');
    expect(back.statusCode, back.body).toBe(201);
    expect(back.json().data.user.id).not.toBe(leaver.id);
    expect((await del('no-such-user')).statusCode).toBe(404);
  });
});

describe('accounts that sign in through SSO', () => {
  const sso = (email: string, provider = 'okta', role: 'admin' | 'analyst' | 'viewer' = 'viewer') =>
    findOrCreateSSOUser(provider, email, 'Sam', 'L', role, true);

  it('an assertion for a password account\'s email is refused: no second account, no takeover', async () => {
    const before = (await listUsers()).length;
    await expect(sso('ADA.lovelace@example.com')).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
    await expect(sso('ada.lovelace@example.com')).rejects.toBeInstanceOf(AccountConflictError);
    expect((await listUsers()).length).toBe(before);
    expect(await findUserByEmail('ada.lovelace@example.com')).toMatchObject({ username: 'ada', authMethod: 'local' });
    // The password account still signs in
    expect((await login('ada')).statusCode).toBe(200);
  });

  it('an account of one provider is not handed to another', async () => {
    const first = await sso('sam@example.com', 'okta');
    expect(first).toMatchObject({ authMethod: 'sso', ssoProvider: 'okta' });
    await expect(sso('sam@example.com', 'entra')).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
    // The same provider finds the same account, whatever case it sends
    expect((await sso('Sam@Example.com', 'okta'))?.id).toBe(first!.id);
  });

  it('has no password: none can be set, and none signs it in', async () => {
    const sam = (await findUserByEmail('sam@example.com'))!;
    const link = await app.inject({ method: 'POST', url: `/api/v1/users/${sam.id}/password-link`, headers: operator });
    expect(link.statusCode, link.body).toBe(409);
    expect(link.json()).toMatchObject({ code: 'SSO_ACCOUNT' });
    await expect(setPassword(sam.id, PASSWORD)).rejects.toMatchObject({ code: 'SSO_ACCOUNT' });
    expect((await login(sam.username, 'SSO_AUTH_ONLY')).statusCode).toBe(401);
    expect((await login('sam@example.com', PASSWORD)).statusCode).toBe(401);
  });

  it('deleting a provider is refused while every active admin signs in through it', async () => {
    const config = {
      provider: 'okta', displayName: 'Okta', entityId: 'https://idp.example.test/metadata', ssoUrl: 'https://idp.example.test/sso', certificate: 'x',
      attributeMapping: { userId: 'uid', email: 'email', firstName: 'givenName', lastName: 'sn', role: 'role', groups: 'groups' },
      autoProvision: true, defaultRole: 'viewer', groupRoleMapping: {}, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    } satisfies SSOConfig;
    await store.set('sso_configs', 'okta', config);

    // An admin who signs in through Okta administers the server, and makes every password admin an analyst
    const sam = (await findUserByEmail('sam@example.com'))!;
    await findOrCreateSSOUser('okta', 'sam@example.com', 'Sam', 'L', 'admin', true);
    const asSam = as((await issueSessionToken({ id: sam.id, role: 'admin', username: sam.username }, undefined, 'sso', 'okta')).token);
    const passwordAdmins = (await listUsers()).filter((u) => u.role === 'admin' && u.status === 'active' && u.authMethod === 'local');
    for (const u of passwordAdmins) expect((await put(u.id, { role: 'analyst' }, asSam)).statusCode).toBe(200);

    // Deleting the provider would leave nobody who can administer the server
    const refused = await app.inject({ method: 'DELETE', url: '/api/v1/sso/providers/okta', headers: asSam });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'LAST_ADMIN' });
    expect(await store.has('sso_configs', 'okta')).toBe(true);

    // With an admin who signs in with a password, it goes, and the provider's sessions end
    expect((await put(passwordAdmins[0]!.id, { role: 'admin' }, asSam)).statusCode).toBe(200);
    const session = await startSession({ id: sam.id, role: 'admin', username: sam.username }, undefined, 'sso', 'okta');
    expect(await activeSession(session.id)).not.toBeNull();
    const gone = await app.inject({ method: 'DELETE', url: '/api/v1/sso/providers/okta', headers: asSam });
    expect(gone.statusCode, gone.body).toBe(204);
    expect(await activeSession(session.id)).toBeNull();
  });
});
