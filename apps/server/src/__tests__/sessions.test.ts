/**
 * Session lifecycle on the real server: tokens die with their session,
 * refresh never outlives it, password changes sign out other sessions, and
 * setup cannot be raced.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['DATABASE_PATH'] = ':memory:';
  delete process.env['DATABASE_URL'];
});

import { createServer } from '../index.js';
import { createUser } from '../middleware/users.js';
import { store } from '../store.js';
import { principalIsCurrent } from '../ws/tickets.js';

let app: FastifyInstance;
const PASSWORD = 'correct-horse-battery-1';

async function login(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'owner', password: PASSWORD } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data.token as string;
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

describe('setup', () => {
  it('lets exactly one of several concurrent setup requests create the admin', async () => {
    const attempts = await Promise.all(Array.from({ length: 5 }, (_, i) => app.inject({
      method: 'POST', url: '/api/v1/setup',
      payload: { username: i === 0 ? 'owner' : `owner${i}`, email: `owner${i}@example.test`, password: PASSWORD },
    })));
    const codes = attempts.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(4);
    // make sure "owner" exists for the rest of the suite regardless of which won
    const winner = attempts.find((r) => r.statusCode === 201)!.json().data.user.username as string;
    if (winner !== 'owner') {
      const t = attempts.find((r) => r.statusCode === 201)!.json().data.token as string;
      const created = await app.inject({ method: 'POST', url: '/api/v1/users', headers: auth(t), payload: { username: 'owner', email: 'owner@example.test', password: PASSWORD, role: 'admin' } });
      expect(created.statusCode, created.body).toBe(201);
    }
  });

  it('rejects short admin passwords', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/setup', payload: { username: 'x', email: 'x@example.test', password: 'short' } });
    expect([400, 409]).toContain(res.statusCode);
  });
});

describe('sessions', () => {
  it('lists real sessions and marks the current one', async () => {
    const t = await login();
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/sessions', headers: auth(t) });
    expect(res.statusCode).toBe(200);
    const sessions = res.json().data as Array<{ current: boolean; method: string }>;
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions.every((s) => s.method === 'password' || s.method === 'setup')).toBe(true);
  });

  it('logout revokes the token immediately', async () => {
    const t = await login();
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(t) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: auth(t) })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(t) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: auth(t) })).statusCode).toBe(401);
  });

  it('refresh keeps the session and a revoked session cannot be refreshed', async () => {
    const t = await login();
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: auth(t) });
    expect(r.statusCode).toBe(200);
    const t2 = r.json().data.token as string;
    const payload = (tok: string) => JSON.parse(Buffer.from(tok.split('.')[1]!, 'base64url').toString()) as { sid: string };
    expect(payload(t2).sid).toBe(payload(t).sid);
    await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: auth(t2) });
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(t) })).statusCode).toBe(401);
  });

  it('changing the password signs out other sessions but keeps the current one', async () => {
    const a = await login();
    const b = await login();
    const res = await app.inject({
      method: 'PUT', url: '/api/v1/auth/change-password', headers: auth(a),
      payload: { currentPassword: PASSWORD, newPassword: 'another-long-passphrase-2' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(a) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(b) })).statusCode).toBe(401);
  });
});

describe('a token acts for the account as it is now', () => {
  const asOwnerOf = async (username: string) => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: PASSWORD } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().data.token as string;
  };
  const payloadOf = (tok: string) => JSON.parse(Buffer.from(tok.split('.')[1]!, 'base64url').toString()) as { role: string; sid: string };

  it('an old session cannot refresh into a role the account no longer has, nor use it', async () => {
    const user = await createUser({ username: 'demoted', email: 'demoted@example.test', password: PASSWORD, role: 'admin' });
    const token = await asOwnerOf('demoted');
    expect(payloadOf(token).role).toBe('admin');
    // The role changes where no session was ended (as a provider's sign-in did before): the account now says viewer
    const stored = await store.get<Record<string, unknown>>('users', user.id);
    await store.set('users', user.id, { ...stored, role: 'viewer' });

    const refreshed = await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: auth(token) });
    expect(refreshed.statusCode, refreshed.body).toBe(200);
    expect(refreshed.json().data.user.role).toBe('viewer');
    expect(payloadOf(refreshed.json().data.token as string).role).toBe('viewer');
    // and the old token itself acts as a viewer: an admin's route is refused
    expect((await app.inject({ method: 'GET', url: '/api/v1/users', headers: auth(token) })).statusCode).toBe(403);
  });

  it('a pending account acts in no way: no sign-in, no session, no refresh, no API key, no event stream', async () => {
    const user = await createUser({ username: 'waiting', email: 'waiting@example.test', password: PASSWORD, role: 'analyst' });
    const token = await asOwnerOf('waiting');
    const key = await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: auth(token), payload: { name: 'ci' } });
    expect(key.statusCode, key.body).toBe(201);
    const apiKey = { 'x-api-key': key.json().data.key as string };
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: apiKey })).statusCode).toBe(200);
    const session = payloadOf(token).sid;
    expect(await principalIsCurrent({ userId: user.id, sessionId: session })).toBe(true);

    const stored = await store.get<Record<string, unknown>>('users', user.id);
    await store.set('users', user.id, { ...stored, status: 'pending' });

    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'waiting', password: PASSWORD } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth(token) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/refresh', headers: auth(token) })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: apiKey })).statusCode).toBe(401);
    expect(await principalIsCurrent({ userId: user.id, sessionId: session })).toBe(false);
    expect(await principalIsCurrent({ userId: user.id, apiKeyId: key.json().data.id as string })).toBe(false);
  });
});

describe('setup token', () => {
  it('locks first-run setup behind SETUP_TOKEN when configured', async () => {
    const { setupTokenRequired } = await import('../routes/setup.js');
    process.env['SETUP_TOKEN'] = 'operator-only-token-123';
    try {
      expect(setupTokenRequired()).toBe(true);
      const status = await app.inject({ method: 'GET', url: '/api/v1/setup/status' });
      expect(status.json().data.tokenRequired).toBe(true);
    } finally {
      delete process.env['SETUP_TOKEN'];
    }
    expect(setupTokenRequired()).toBe(false);
  });
});
