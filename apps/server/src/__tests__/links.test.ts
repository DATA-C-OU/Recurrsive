/**
 * The one way in for people, on the real server and store: a link by which a
 * person chooses their own password, to join or to get back in. Its token is
 * a credential (whoever holds it is let in): it is in the answer that makes
 * the link and nowhere else, works once, and stops when it is replaced, runs
 * out, or the account it is for is disabled, deleted or given a password.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { store } from '../store.js';
import { redactRequestUrl } from '../middleware/audit.js';
import { pruneLinks } from '../middleware/links.js';
import { createUser, findOrCreateSSOUser } from '../middleware/users.js';
import { signIn, TEST_PASSWORD } from './helpers/sign-in.js';

let app: FastifyInstance;
const { headers: admin } = await signIn('admin', 'links-admin');
const { headers: viewer } = await signIn('viewer', 'links-viewer');
const CHOSEN = 'Chosen-by-the-person-1';

const post = (url: string, payload?: object, headers = {}) => app.inject({ method: 'POST', url, headers, ...(payload ? { payload } : {}) });
const invite = async (email: string, role = 'viewer') => (await post('/api/v1/invites', { email, role }, admin)).json().data as { id: string; token: string; url: string | null };
const linkFor = (id: string, headers = admin) => post(`/api/v1/users/${id}/password-link`, undefined, headers);
const open = (token: string) => post('/api/v1/links/open', { token });
const use = (token: string, chosen: object) => post('/api/v1/links/use', { token, ...chosen });
const login = (username: string, password: string) => post('/api/v1/auth/login', { username, password });
const me = (token: string) => app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${token}` } });
const person = (name: string, role: 'admin' | 'analyst' | 'viewer' = 'viewer') => createUser({ username: name, email: `${name}@example.test`, password: TEST_PASSWORD, role });

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(() => app.close());
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('an invitation', () => {
  it('lets the person who opens it choose a username and a password, once, and signs them in', async () => {
    const { token } = await invite('new.person@example.test', 'analyst');
    expect((await open(token)).json().data).toMatchObject({ kind: 'join', email: 'new.person@example.test', role: 'analyst', username: null });
    // Without a username there is nothing to make, and the link still works
    expect((await use(token, { password: CHOSEN })).statusCode).toBe(400);
    expect((await use(token, { password: 'too short', username: 'newperson' })).statusCode).toBe(400);

    const joined = await use(token, { password: CHOSEN, username: 'newperson', displayName: 'New Person' });
    expect(joined.statusCode, joined.body).toBe(201);
    expect(joined.json().data.user).toMatchObject({ username: 'newperson', email: 'new.person@example.test', role: 'analyst', displayName: 'New Person', status: 'active' });
    expect(joined.body).not.toContain('passwordHash');
    expect((await me(joined.json().data.token)).json().data).toMatchObject({ username: 'newperson', role: 'analyst' });
    expect((await login('newperson', CHOSEN)).statusCode).toBe(200);

    expect((await open(token)).json()).toMatchObject({ code: 'LINK_UNKNOWN' });
    expect((await use(token, { password: CHOSEN, username: 'another' })).statusCode).toBe(404);
    const list = await app.inject({ method: 'GET', url: '/api/v1/invites', headers: admin });
    expect(list.json().data.map((i: { email: string }) => i.email)).not.toContain('new.person@example.test');
  });

  it('is for an address without an account; asked for again, the new link takes the place of the one before', async () => {
    await person('settled');
    const refused = await post('/api/v1/invites', { email: 'SETTLED@example.test', role: 'viewer' }, admin);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'EMAIL_TAKEN' });

    const first = await invite('asked@example.test');
    const second = await invite('Asked@example.test', 'analyst');
    expect((await open(first.token)).statusCode).toBe(404);
    expect((await open(second.token)).json().data).toMatchObject({ role: 'analyst' });
    const waiting = (await app.inject({ method: 'GET', url: '/api/v1/invites', headers: admin })).json().data.filter((i: { email: string }) => /asked/i.test(i.email));
    expect(waiting).toEqual([expect.objectContaining({ id: second.id, status: 'pending', invitedBy: 'links-admin' })]);

    expect((await app.inject({ method: 'DELETE', url: `/api/v1/invites/${second.id}`, headers: admin })).statusCode).toBe(200);
    expect((await open(second.token)).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/invites/${second.id}`, headers: admin })).statusCode).toBe(404);
  });

  it('still works when the username chosen is another\'s, and only one of two who use it at once gets in', async () => {
    await person('taken');
    const { token } = await invite('chooser@example.test');
    const refused = await use(token, { password: CHOSEN, username: 'taken' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'USERNAME_TAKEN' });
    const both = await Promise.all(['chooser1', 'chooser2'].map((username) => use(token, { password: CHOSEN, username })));
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 404]);
  });

  it('runs out after a week, is listed as run out for a month, then forgotten', async () => {
    const { id, token } = await invite('late@example.test');
    vi.useFakeTimers({ now: Date.now() + 7 * 86_400_000 + 1000, toFake: ['Date'] });
    expect((await open(token)).statusCode).toBe(410);
    expect((await use(token, { password: CHOSEN, username: 'late' })).json()).toMatchObject({ code: 'LINK_EXPIRED' });
    const { headers } = await signIn('admin', 'links-admin'); // the first session ran out too
    const listed = async () => (await app.inject({ method: 'GET', url: '/api/v1/invites', headers })).json().data.find((i: { id: string }) => i.id === id);
    expect(await listed()).toMatchObject({ status: 'expired' });
    await pruneLinks();
    expect(await listed()).toBeDefined();
    await pruneLinks(Date.now() + 31 * 86_400_000);
    expect(await listed()).toBeUndefined();
  });
});

describe('a link to a new password', () => {
  it('leaves the old password working until it is used, then ends the sessions and signs the person in', async () => {
    const ada = await person('ada', 'analyst');
    const before = (await login('ada', TEST_PASSWORD)).json().data.token as string;
    const made = await linkFor(ada.id);
    expect(made.statusCode, made.body).toBe(201);
    const { token } = made.json().data;
    expect((await open(token)).json().data).toMatchObject({ kind: 'password', username: 'ada', email: 'ada@example.test' });
    expect((await me(before)).statusCode).toBe(200);
    expect((await login('ada', TEST_PASSWORD)).statusCode).toBe(200);

    const used = await use(token, { password: CHOSEN });
    expect(used.statusCode, used.body).toBe(201);
    expect(used.json().data.user).toMatchObject({ id: ada.id, role: 'analyst' });
    expect((await me(used.json().data.token)).statusCode).toBe(200);
    expect((await me(before)).statusCode).toBe(401);
    expect((await login('ada', TEST_PASSWORD)).statusCode).toBe(401);
    expect((await login('ada', CHOSEN)).statusCode).toBe(200);
    expect((await use(token, { password: CHOSEN })).statusCode).toBe(404);
  });

  it('lets in somebody who was locked out by guessing', async () => {
    const bob = await person('bob');
    for (let i = 0; i < 6; i++) await login('bob', 'not-the-password');
    expect((await login('bob', TEST_PASSWORD)).statusCode).toBe(429);
    await use((await linkFor(bob.id)).json().data.token, { password: CHOSEN });
    expect((await login('bob', CHOSEN)).statusCode).toBe(200);
  });

  it('is an admin\'s to make, one at a time, and never for an account without a password or that is disabled', async () => {
    const eve = await person('eve');
    expect((await linkFor(eve.id, viewer)).statusCode).toBe(403);
    expect((await linkFor('nobody')).statusCode).toBe(404);
    const first = (await linkFor(eve.id)).json().data.token;
    const second = (await linkFor(eve.id)).json().data.token;
    expect((await open(first)).statusCode).toBe(404);

    // Disabled, the link stops; enabled again, it does not come back
    const set = (status: string) => app.inject({ method: 'PUT', url: `/api/v1/users/${eve.id}`, headers: admin, payload: { status } });
    await set('disabled');
    expect((await linkFor(eve.id)).json()).toMatchObject({ code: 'ACCOUNT_DISABLED' });
    await set('active');
    expect((await open(second)).statusCode).toBe(404);

    const sam = await findOrCreateSSOUser('okta', 'sam@example.test', 'Sam', 'L', 'viewer', true);
    expect((await linkFor(sam!.id)).json()).toMatchObject({ code: 'SSO_ACCOUNT' });
  });

  it('stops when the person changes the password themselves, and when the account is deleted', async () => {
    const kim = await person('kim');
    const session = (await login('kim', TEST_PASSWORD)).json().data.token as string;
    const one = (await linkFor(kim.id)).json().data.token;
    const changed = await app.inject({ method: 'PUT', url: '/api/v1/auth/change-password', headers: { authorization: `Bearer ${session}` }, payload: { currentPassword: TEST_PASSWORD, newPassword: CHOSEN } });
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await me(session)).statusCode).toBe(200);
    expect((await open(one)).statusCode).toBe(404);
    const two = (await linkFor(kim.id)).json().data.token;
    await app.inject({ method: 'DELETE', url: `/api/v1/users/${kim.id}`, headers: admin });
    expect((await open(two)).statusCode).toBe(404);
  });
});

describe('the token of a link', () => {
  it('is in the answer that makes it and nowhere else: not a list, the store, or the audit trail', async () => {
    const zoe = await person('zoe');
    const tokens = [(await invite('kept@example.test', 'admin')).token, (await linkFor(zoe.id)).json().data.token as string];
    for (const token of tokens) { expect(token).toMatch(/^[0-9a-f]{64}$/); expect((await open(token)).statusCode).toBe(200); }
    const trail = await app.inject({ method: 'GET', url: '/api/v1/audit?limit=1000', headers: admin });
    const everywhere = [
      (await app.inject({ method: 'GET', url: '/api/v1/invites', headers: admin })).body, trail.body,
      JSON.stringify(await store.all('links')), JSON.stringify([...(await store.all('audit_events')), ...(await store.all('audit_reads'))]),
    ].join('\n');
    expect(everywhere).toContain('/api/v1/links/open');
    for (const token of tokens) expect(everywhere).not.toContain(token);
    expect(everywhere.split('tokenHash')).toHaveLength((await store.count('links')) + 1); // in the store alone
    expect((await app.inject({ method: 'GET', url: '/api/v1/audit', headers: viewer })).statusCode).toBe(403);
  });

  it('follows a # in the address, which no server is sent; without a dashboard\'s address there is none to give', async () => {
    vi.stubEnv('DASHBOARD_URL', 'https://app.example.test/');
    const { token, url } = await invite('where@example.test');
    expect(url).toBe(`https://app.example.test/link#${token}`);
    vi.stubEnv('DASHBOARD_URL', '');
    vi.stubEnv('CORS_ORIGIN', '');
    expect((await invite('where@example.test')).url).toBeNull();
  });

  it('a wrong one opens nothing', async () => {
    expect((await open('0'.repeat(64))).statusCode).toBe(404);
    expect((await use('0'.repeat(64), { password: CHOSEN, username: 'nobody' })).statusCode).toBe(404);
  });
});

describe('what an account can get in with', () => {
  it('an admin sees when each last signed in, each session and key, and signs one out everywhere', async () => {
    const max = await person('max');
    const row = async () => (await app.inject({ method: 'GET', url: '/api/v1/users', headers: admin })).json().data.find((u: { id: string }) => u.id === max.id);
    expect(await row()).toMatchObject({ lastSignInAt: null, sessions: 0, apiKeys: 0 });

    const [one, two] = [(await login('max', TEST_PASSWORD)).json().data.token as string, (await login('max', TEST_PASSWORD)).json().data.token as string];
    const key = (await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: { authorization: `Bearer ${one}` }, payload: { name: 'ci' } })).json().data.key as string;
    expect(await row()).toMatchObject({ lastSignInAt: expect.stringMatching(/^20/), sessions: 2, apiKeys: 1 });

    const access = await app.inject({ method: 'GET', url: `/api/v1/users/${max.id}/access`, headers: admin });
    expect(access.json().data).toMatchObject({ sessions: [{ method: 'password', current: false }, { method: 'password', current: false }], apiKeys: [{ name: 'ci', owner: 'max' }] });
    expect(access.body).not.toContain(key);
    expect((await app.inject({ method: 'GET', url: `/api/v1/users/${max.id}/access`, headers: viewer })).statusCode).toBe(403);

    // One of them, then all; the key goes on until it is revoked
    await app.inject({ method: 'DELETE', url: `/api/v1/auth/sessions/${access.json().data.sessions[0].id}`, headers: admin });
    expect((await row()).sessions).toBe(1);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/users/${max.id}/sessions`, headers: admin })).json().data).toEqual({ revoked: 1 });
    expect([(await me(one)).statusCode, (await me(two)).statusCode]).toEqual([401, 401]);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } })).statusCode).toBe(200);
  });

  it('an admin never makes an account with a password, nor gives one to another\'s', async () => {
    const lea = await person('lea');
    expect((await post('/api/v1/users', { username: 'x', email: 'x@example.test', password: CHOSEN }, admin)).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: `/api/v1/users/${lea.id}`, headers: admin, payload: { password: CHOSEN } })).statusCode).toBe(400);
    expect((await login('lea', TEST_PASSWORD)).statusCode).toBe(200);
  });
});

describe('password-link, run where the server runs', () => {
  it('gives the only admin a way back in, which the running server takes, and names the admins to whoever forgot the name too', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'recurrsive-password-link-'));
    const dist = (file: string) => fileURLToPath(new URL(`../../dist/${file}`, import.meta.url));
    const env = { PATH: process.env['PATH'], NODE_ENV: 'development', LOG_LEVEL: 'error', DATABASE_PATH: join(dir, 'server.db'), DASHBOARD_URL: 'https://app.example.test' };
    const node = (...args: string[]) => promisify(execFile)(process.execPath, args, { env, cwd: dir })
      .then((r) => ({ code: 0, ...r }), (e: { code: number; stdout: string; stderr: string }) => ({ code: e.code, stdout: e.stdout, stderr: e.stderr }));
    try {
      expect(await node(dist('bin.js'), 'password-link')).toMatchObject({ code: 1, stderr: expect.stringContaining('Whose password?') });
      expect(await node(dist('bin.js'), 'password-link', 'owner')).toMatchObject({ code: 1, stderr: expect.stringContaining('There is no account at all in') });

      // The server's own process: it makes the account, waits for the link on its input, and lets its holder in
      const server = `
        const { store } = await import('${dist('store.js')}'); await store.initialize();
        const { createUser } = await import('${dist('middleware/users.js')}'); const { openLink } = await import('${dist('middleware/links.js')}');
        await createUser({ username: 'owner', email: 'owner@example.test', password: 'forgotten-by-its-owner', role: 'admin' });
        const { promisify } = await import('node:util'); const { execFile } = await import('node:child_process');
        const run = (who) => promisify(execFile)(process.execPath, ['${dist('bin.js')}', 'password-link', who]).then((r) => r.stdout, (e) => e.stderr);
        const said = await run('owner@example.test'); const token = said.trim().split('#')[1];
        console.log(JSON.stringify({ said, opens: (await openLink(token)).user.username, other: await run('admin') }));`;
      const ran = await node('--input-type=module', '-e', server);
      expect(ran.code, ran.stderr).toBe(0);
      const { said, opens, other } = JSON.parse(ran.stdout) as Record<string, string>;
      expect(said).toMatch(/^owner chooses a new password here, once, until 20\S+:\nhttps:\/\/app\.example\.test\/link#[0-9a-f]{64}\n$/);
      expect(opens).toBe('owner');
      expect(other).toContain('No account is called admin. The admins: owner.');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('redactRequestUrl', () => {
  it('takes credentials out of query strings and secret route parameters', () => {
    expect(redactRequestUrl('/ws?token=abc.def.ghi&x=1')).toBe('/ws?token=%5BREDACTED%5D&x=1');
    expect(redactRequestUrl('/api/v1/things/deadbeefdeadbeef/use', { token: 'deadbeefdeadbeef' })).toBe('/api/v1/things/[REDACTED]/use');
    expect(redactRequestUrl('/api/v1/projects/abc')).toBe('/api/v1/projects/abc');
  });
});
