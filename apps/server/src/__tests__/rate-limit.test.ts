/**
 * The rate limit on the real server: a signed-in request is counted by its
 * account, any other by the address it comes from. Real accounts, real
 * sign-ins; nothing of the server is replaced.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { createUser } from '../middleware/users.js';

const PASSWORD = 'correct horse battery staple 42';
const OFFICE = '203.0.113.10';
const HOME = '198.51.100.7';
/** Per minute: an address that is not signed in, and a signed-in account. */
const ADDRESS_MAX = 6;
const ACCOUNT_MAX = 9;

let app: FastifyInstance;
const saved = process.env['RATE_LIMIT_USER_MAX'];

async function signIn(username: string, role: 'viewer' | 'admin', from: string) {
  await createUser({ username, email: `${username}@example.test`, password: PASSWORD, role });
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: PASSWORD }, remoteAddress: from });
  expect(res.statusCode, res.body).toBe(200);
  return { authorization: `Bearer ${res.json().data.token as string}` };
}

const me = (headers: Record<string, string>, from: string) => app.inject({ method: 'GET', url: '/api/v1/auth/me', headers, remoteAddress: from });

beforeAll(async () => {
  process.env['RATE_LIMIT_USER_MAX'] = String(ACCOUNT_MAX);
  app = await createServer({ logger: false, rateLimitMax: ADDRESS_MAX });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  if (saved === undefined) delete process.env['RATE_LIMIT_USER_MAX']; else process.env['RATE_LIMIT_USER_MAX'] = saved;
});

describe('the rate limit', () => {
  it('gives each signed-in account its own budget: two people behind one address do not share it', async () => {
    const ada = await signIn('rl-ada', 'viewer', OFFICE);
    const grace = await signIn('rl-grace', 'viewer', OFFICE);

    for (let i = 1; i <= ACCOUNT_MAX; i++) {
      const res = await me(ada, OFFICE);
      expect(res.statusCode, `request ${i}`).toBe(200);
      expect(res.headers['ratelimit-limit']).toBe(String(ACCOUNT_MAX));
      expect(res.headers['ratelimit-remaining']).toBe(String(ACCOUNT_MAX - i));
    }
    const over = await me(ada, OFFICE);
    expect(over.statusCode).toBe(429);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect(over.json()).toMatchObject({ error: 'Too Many Requests' });

    // Grace, at the next desk, is not affected by what Ada spent
    const hers = await me(grace, OFFICE);
    expect(hers.statusCode).toBe(200);
    expect(hers.headers['ratelimit-remaining']).toBe(String(ACCOUNT_MAX - 1));
  });

  it('counts an account wherever it comes from: another address is not another budget', async () => {
    const lin = await signIn('rl-lin', 'viewer', OFFICE);
    for (let i = 0; i < ACCOUNT_MAX; i++) expect((await me(lin, i % 2 ? OFFICE : HOME)).statusCode).toBe(200);
    expect((await me(lin, HOME)).statusCode).toBe(429);
    expect((await me(lin, '192.0.2.99')).statusCode).toBe(429);
  });

  it('counts requests that are not signed in by their address, a made-up token included', async () => {
    const from = '192.0.2.1';
    const guesses = [{}, { authorization: 'Bearer made.up.token' }, { 'x-api-key': 'rk_made_up_key_0123456789' }];
    for (let i = 1; i <= ADDRESS_MAX; i++) {
      const res = await me(guesses[i % guesses.length]!, from);
      expect(res.statusCode, `request ${i}`).toBe(401);
      expect(res.headers['ratelimit-limit']).toBe(String(ADDRESS_MAX));
    }
    expect((await me({}, from)).statusCode).toBe(429);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'nobody', password: 'x' }, remoteAddress: from })).statusCode).toBe(429);
    // Someone else's address is someone else's budget
    expect((await me({}, '192.0.2.2')).statusCode).toBe(401);
  });

  it('an API key spends its owner\'s budget, not one of its own', async () => {
    const dev = await signIn('rl-dev', 'viewer', HOME);
    const created = await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers: dev, payload: { name: 'pipeline' }, remoteAddress: HOME });
    expect(created.statusCode, created.body).toBe(201);
    const key = { 'x-api-key': created.json().data.key as string };
    // One request spent creating the key; the key and the session then draw on the same budget
    for (let i = 0; i < ACCOUNT_MAX - 1; i++) expect((await me(i % 2 ? key : dev, HOME)).statusCode).toBe(200);
    expect((await me(key, '192.0.2.50')).statusCode).toBe(429);
    expect((await me(dev, HOME)).statusCode).toBe(429);
  });

  it('health checks are not counted, and the configuration says both limits', async () => {
    for (let i = 0; i < ADDRESS_MAX * 3; i++) {
      const res = await app.inject({ method: 'GET', url: '/health', remoteAddress: '192.0.2.77' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['ratelimit-limit']).toBeUndefined();
    }
    const admin = await signIn('rl-admin', 'admin', '192.0.2.78');
    const config = await app.inject({ method: 'GET', url: '/api/v1/config', headers: admin, remoteAddress: '192.0.2.78' });
    expect(config.json().data.security.rate_limit).toEqual({ max: ADDRESS_MAX, account_max: ACCOUNT_MAX, window_seconds: 60 });
  });
});
