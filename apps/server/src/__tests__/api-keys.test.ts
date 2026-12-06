/**
 * API keys are personal, like access tokens: every signed-in person creates
 * their own, a key acts for its owner (never above the owner's role, and not
 * once the owner is disabled), a key cannot mint keys, each person sees and
 * revokes their own, and an admin sees every key with its owner and revokes
 * any. Real server, real users and sessions; nothing is replaced.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { createUser, deleteUser } from '../middleware/users.js';
import { clearApiKeys, MAX_API_KEYS_PER_USER } from '../middleware/api-keys.js';

let app: FastifyInstance;
const PASSWORD = 'A-long-enough-passw0rd!';
const tokens: Record<'viewer' | 'analyst' | 'admin', string> = { viewer: '', analyst: '', admin: '' };
const ids: Record<'viewer' | 'analyst' | 'admin', string> = { viewer: '', analyst: '', admin: '' };
const as = (token: string) => ({ authorization: `Bearer ${token}` });

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  await clearApiKeys();
  const stamp = Date.now();
  for (const role of ['viewer', 'analyst', 'admin'] as const) {
    const user = await createUser({ username: `keys-${role}-${stamp}`, email: `keys-${role}-${stamp}@example.com`, password: PASSWORD, role });
    ids[role] = user.id;
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: user.username, password: PASSWORD } });
    expect(res.statusCode, res.body).toBe(200);
    tokens[role] = res.json().data.token as string;
  }
});

afterAll(async () => {
  await clearApiKeys();
  await app.close();
});

async function createKey(token: string, name: string) {
  return app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: as(token), payload: { name } });
}

describe('API keys', () => {
  it('any role creates its own key, which acts as that person and cannot mint keys', async () => {
    const created = await createKey(tokens.viewer, 'my editor');
    expect(created.statusCode, created.body).toBe(201);
    const key = created.json().data.key as string;
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } });
    expect(me.json().data).toMatchObject({ id: ids.viewer, role: 'viewer' });
    // a viewer's key reads, and is refused what a viewer is refused
    expect((await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: { 'x-api-key': key }, payload: { path: '/nowhere' } })).statusCode).toBe(403);
    const minted = await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: { 'x-api-key': key }, payload: { name: 'from a key' } });
    expect(minted.statusCode).toBe(403);
    expect(minted.json().message).toMatch(/signed in, not with another key/);
  });

  it("each person lists their own keys; only an admin lists everyone's, with the owner", async () => {
    await clearApiKeys();
    await createKey(tokens.viewer, 'viewer key');
    await createKey(tokens.analyst, 'analyst key');
    const mine = (await app.inject({ method: 'GET', url: '/api/v1/api-keys', headers: as(tokens.viewer) })).json().data as Array<{ name: string }>;
    expect(mine.map((k) => k.name)).toEqual(['viewer key']);
    expect((await app.inject({ method: 'GET', url: '/api/v1/api-keys?all=true', headers: as(tokens.viewer) })).statusCode).toBe(403);
    const everyone = (await app.inject({ method: 'GET', url: '/api/v1/api-keys?all=true', headers: as(tokens.admin) })).json().data as Array<{ name: string; owner: string }>;
    expect(everyone.map((k) => `${k.owner.split('-')[1]}:${k.name}`).sort()).toEqual(['analyst:analyst key', 'viewer:viewer key']);
    expect((await app.inject({ method: 'GET', url: '/api/v1/api-keys', headers: as(tokens.admin) })).json().data).toEqual([]);
  });

  it("a person revokes their own key; another person's is not found; an admin revokes any", async () => {
    const id = (await createKey(tokens.viewer, 'v')).json().data.id as string;
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/api-keys/${id}`, headers: as(tokens.analyst) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/api-keys/${id}`, headers: as(tokens.viewer) })).statusCode).toBe(200);
    const other = (await createKey(tokens.analyst, 'a')).json().data.id as string;
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/api-keys/${other}`, headers: as(tokens.admin) })).statusCode).toBe(200);
  });

  it('a disabled owner\'s keys stop working', async () => {
    const stamp = Date.now();
    const leaver = await createUser({ username: `keys-leaver-${stamp}`, email: `keys-leaver-${stamp}@example.com`, password: PASSWORD, role: 'analyst' });
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: leaver.username, password: PASSWORD } });
    const key = (await createKey(login.json().data.token as string, 'ci')).json().data.key as string;
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } })).statusCode).toBe(200);
    await deleteUser(leaver.id);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { 'x-api-key': key } })).statusCode).toBe(401);
  });

  it('refuses a key that has already expired, and caps the keys one person keeps', async () => {
    await clearApiKeys();
    const past = await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: as(tokens.analyst), payload: { name: 'old', expiresAt: '2020-01-01T00:00:00.000Z' } });
    expect(past.statusCode).toBe(400);
    for (let i = 0; i < MAX_API_KEYS_PER_USER; i++) expect((await createKey(tokens.analyst, `k${i}`)).statusCode).toBe(201);
    const over = await createKey(tokens.analyst, 'one more');
    expect(over.statusCode).toBe(409);
    expect(over.json().message).toMatch(/revoke one first/);
    // the cap is per person
    expect((await createKey(tokens.viewer, 'mine')).statusCode).toBe(201);
  });
});
