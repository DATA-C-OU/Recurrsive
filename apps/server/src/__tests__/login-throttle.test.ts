/**
 * Password guessing at the login is limited: by account and address, by
 * account, and by address. Real server, real users and password hashes;
 * only the client's address is chosen (Fastify's `remoteAddress`).
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { createUser, deleteUser } from '../middleware/users.js';
import {
  clearLoginThrottle,
  loginRetryAfter,
  recordLoginFailure,
  LOGIN_WINDOW_MS,
  MAX_FAILURES_PER_ACCOUNT,
  MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS,
  MAX_FAILURES_PER_ADDRESS,
} from '../middleware/login-throttle.js';

let app: FastifyInstance;
const PASSWORD = 'A-long-enough-passw0rd!';
const stamp = Date.now();
const USERNAME = `throttle-${stamp}`;
let userId = '';

async function login(username: string, password: string, address = '203.0.113.10') {
  return app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password }, remoteAddress: address });
}

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const user = await createUser({ username: USERNAME, email: `${USERNAME}@example.com`, password: PASSWORD, role: 'viewer' });
  userId = user.id;
});

beforeEach(() => {
  clearLoginThrottle();
});

afterAll(async () => {
  await deleteUser(userId);
  await app.close();
});

describe('login throttle', () => {
  it('refuses an account from an address after five wrong passwords, even with the right one', async () => {
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) {
      const wrong = await login(USERNAME, `wrong-${i}`);
      expect(wrong.statusCode, wrong.body).toBe(401);
    }
    const refused = await login(USERNAME, PASSWORD);
    expect(refused.statusCode, refused.body).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'LOGIN_THROTTLED' });
    expect(refused.json().message).toMatch(/Try again in \d+ minutes?\./);
    const retryAfter = Number(refused.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(LOGIN_WINDOW_MS / 1000);
  });

  it('does not lock the account out from another address', async () => {
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) await login(USERNAME, `wrong-${i}`, '203.0.113.10');
    expect((await login(USERNAME, PASSWORD, '203.0.113.10')).statusCode).toBe(429);
    const elsewhere = await login(USERNAME, PASSWORD, '198.51.100.7');
    expect(elsewhere.statusCode, elsewhere.body).toBe(200);
  });

  it('counts the account a name resolves to: guesses split between its username and its email share one budget', async () => {
    const email = `${USERNAME}@example.com`;
    for (let i = 0; i < 3; i++) expect((await login(USERNAME, `wrong-${i}`)).statusCode).toBe(401);
    for (let i = 3; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) expect((await login(email.toUpperCase(), `wrong-${i}`)).statusCode).toBe(401);
    expect((await login(USERNAME, PASSWORD)).statusCode).toBe(429);
    expect((await login(email, PASSWORD)).statusCode).toBe(429);
  });

  it('counts a name that resolves to no account as typed, without regard to case or surrounding spaces', async () => {
    const unknown = `Nobody-${stamp}`;
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) await login(unknown.toUpperCase(), `wrong-${i}`);
    expect((await login(` ${unknown.toLowerCase()} `, 'anything-at-all')).statusCode).toBe(429);
    // the account it does not name is untouched
    expect((await login(USERNAME, PASSWORD)).statusCode).toBe(200);
  });

  it('limits wrong current passwords at a password change as it limits sign-ins', async () => {
    const signedIn = await login(USERNAME, PASSWORD);
    expect(signedIn.statusCode).toBe(200);
    const headers = { authorization: `Bearer ${signedIn.json().data.token as string}` };
    const change = (currentPassword: string) => app.inject({
      method: 'PUT', url: '/api/v1/auth/change-password', headers, remoteAddress: '203.0.113.10',
      payload: { currentPassword, newPassword: PASSWORD },
    });
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) expect((await change(`wrong-${i}`)).statusCode).toBe(401);
    const refused = await change(PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'LOGIN_THROTTLED' });
    // the same counters: a sign-in to the account from that address is refused too
    expect((await login(USERNAME, PASSWORD)).statusCode).toBe(429);
  });

  it('logs the account a failed sign-in was for, never what was typed (a password typed into the username field)', async () => {
    const lines: string[] = [];
    const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' '))));
    try {
      const typedPassword = `Hunter2-${stamp}-typed-as-a-name`;
      expect((await login(typedPassword, 'x')).statusCode).toBe(401);
      expect((await login(USERNAME, 'not-the-password')).statusCode).toBe(401);
      const text = lines.join('\n');
      expect(text).not.toContain(typedPassword);
      expect(text).not.toContain(typedPassword.toLowerCase());
      expect(text).toMatch(/Failed login attempt for an unknown name \(#[0-9a-f]{12}\)/);
      expect(text).toContain(`Failed login attempt for account ${userId}`);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('a successful sign-in clears that address\'s failures for the account', async () => {
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS - 1; i++) await login(USERNAME, `wrong-${i}`);
    expect((await login(USERNAME, PASSWORD)).statusCode).toBe(200);
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS - 1; i++) {
      expect((await login(USERNAME, `wrong-again-${i}`)).statusCode).toBe(401);
    }
    expect((await login(USERNAME, PASSWORD)).statusCode).toBe(200);
  });

  it('refuses an account from every address once guesses spread over many addresses reach the account limit', async () => {
    let failures = 0;
    for (let host = 1; failures < MAX_FAILURES_PER_ACCOUNT; host++) {
      for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS - 1 && failures < MAX_FAILURES_PER_ACCOUNT; i++, failures++) {
        expect((await login(USERNAME, `wrong-${failures}`, `203.0.113.${host}`)).statusCode).toBe(401);
      }
    }
    const fresh = await login(USERNAME, PASSWORD, '198.51.100.99');
    expect(fresh.statusCode, fresh.body).toBe(429);
  });

  it('refuses an address that tries a password against many accounts, and nobody else', async () => {
    for (let i = 0; i < MAX_FAILURES_PER_ADDRESS; i++) {
      expect((await login(`nobody-${stamp}-${i}`, 'Winter2026!', '203.0.113.50')).statusCode).toBe(401);
    }
    expect((await login(USERNAME, PASSWORD, '203.0.113.50')).statusCode).toBe(429);
    expect((await login(USERNAME, PASSWORD, '203.0.113.51')).statusCode).toBe(200);
  });

  it('counts again once the window has passed', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS; i++) recordLoginFailure('someone', '203.0.113.1', t0 + i);
    expect(loginRetryAfter('someone', '203.0.113.1', t0 + 10)).toBe(Math.ceil((LOGIN_WINDOW_MS - 10) / 1000));
    expect(loginRetryAfter('someone', '203.0.113.1', t0 + LOGIN_WINDOW_MS - 1)).toBe(1);
    expect(loginRetryAfter('someone', '203.0.113.1', t0 + LOGIN_WINDOW_MS)).toBe(0);
    recordLoginFailure('someone', '203.0.113.1', t0 + LOGIN_WINDOW_MS);
    expect(loginRetryAfter('someone', '203.0.113.1', t0 + LOGIN_WINDOW_MS + 1)).toBe(0);
  });
});

describe('login timing', () => {
  it('an unknown username costs a password hash, as a wrong password does', async () => {
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const time = async (username: string, address: string) => {
      const started = performance.now();
      const res = await login(username, 'not-the-password', address);
      expect(res.statusCode).toBe(401);
      return performance.now() - started;
    };
    const known: number[] = [];
    const unknown: number[] = [];
    // One address each attempt, so neither the pair nor the address limit answers before the hash
    for (let i = 0; i < 7; i++) {
      clearLoginThrottle();
      known.push(await time(USERNAME, `203.0.113.${i + 1}`));
      unknown.push(await time(`nobody-${stamp}`, `203.0.113.${i + 1}`));
    }
    // Without the decoy hash an unknown username answers in well under a tenth of the time
    expect(median(unknown)).toBeGreaterThan(median(known) * 0.5);
  });
});

describe('the audit trail of a sign-in', () => {
  it('names the account that signed in, and nobody for a sign-in that failed', async () => {
    const { getAuditEvents } = await import('../middleware/audit.js');
    expect((await login(USERNAME, PASSWORD, '198.51.100.20')).statusCode).toBe(200);
    expect((await login(USERNAME, 'wrong-password', '198.51.100.21')).statusCode).toBe(401);
    const signIns = (await getAuditEvents({ kind: 'changes', limit: 1000 })).events.filter((e) => e.url === '/api/v1/auth/login');
    expect(signIns.find((e) => e.statusCode === 200)).toMatchObject({ userId, username: USERNAME, role: 'viewer' });
    expect(signIns.find((e) => e.statusCode === 401)).not.toHaveProperty('username');
  });
});
