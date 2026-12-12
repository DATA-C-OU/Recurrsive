/**
 * Authentication, API key, and RBAC middleware tests.
 *
 * Tests cover JWT creation/verification, API key lifecycle, login
 * endpoints, auth middleware enforcement, and RBAC role checks.
 * Route tests use Fastify's `inject()` against a real server instance.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import Fastify from 'fastify';

// ---------------------------------------------------------------------------
// Mock @recurrsive/core BEFORE any app imports
// ---------------------------------------------------------------------------

// The real module, with the logger silenced
vi.mock('@recurrsive/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@recurrsive/core')>()),
  createLogger: vi.fn().mockReturnValue({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

// ---------------------------------------------------------------------------
// Imports under test
// ---------------------------------------------------------------------------

import { createToken, issueSessionToken, verifyToken, authMiddleware, optionalAuth } from '../middleware/auth.js';
import { signIn } from './helpers/sign-in.js';
import type { AuthUser } from '../middleware/auth.js';
import {
  generateApiKey,
  validateApiKey,
  revokeApiKey,
  listApiKeys,
  clearApiKeys,
} from '../middleware/api-keys.js';
import { requireRole, hasMinRole, isValidRole } from '../middleware/rbac.js';
import { createUser, deleteUser, updateUser } from '../middleware/users.js';
import type { Role } from '../middleware/rbac.js';
import { registerAuthRoutes } from '../routes/auth.js';

// ---------------------------------------------------------------------------
// JWT unit tests
// ---------------------------------------------------------------------------

describe('JWT Token — createToken / verifyToken', () => {
  /** A session the token names; verifyToken checks the signature and the claims, the middleware checks the session. */
  const session = { id: 'session-1', expiresAt: new Date(Date.now() + 86_400_000).toISOString() };

  it('creates a token string with three dot-separated parts', async () => {
    const parts = createToken('user-1', 'admin', 'ada', session).split('.');
    expect(parts).toHaveLength(3);
    for (const part of parts) expect(part.length).toBeGreaterThan(0);
  });

  it('verifyToken returns the payload, the session included', async () => {
    const payload = verifyToken(createToken('user-42', 'analyst', 'ada', session));
    expect(payload).toMatchObject({ sub: 'user-42', role: 'analyst', username: 'ada', sid: 'session-1' });
    expect(payload!.exp).toBeGreaterThan(payload!.iat);
  });

  it('rejects a token with a tampered payload', async () => {
    const parts = createToken('user-1', 'admin', undefined, session).split('.');
    expect(verifyToken(`${parts[0]}.${parts[1]!.slice(0, -1)}X.${parts[2]}`)).toBeNull();
  });

  it('rejects a token with a tampered signature', async () => {
    const parts = createToken('user-1', 'admin', undefined, session).split('.');
    expect(verifyToken(`${parts[0]}.${parts[1]}.invalidsignature`)).toBeNull();
  });

  it('rejects a token with wrong number of parts', async () => {
    expect(verifyToken('only.two')).toBeNull();
    expect(verifyToken('one')).toBeNull();
    expect(verifyToken('a.b.c.d')).toBeNull();
  });

  it('rejects an expired token', async () => {
    expect(verifyToken(createToken('user-1', 'viewer', undefined, session, -1))).toBeNull();
  });

  it('respects a custom TTL, and never outlives its session', async () => {
    const payload = verifyToken(createToken('user-1', 'viewer', undefined, session, 7200));
    expect(payload!.exp - payload!.iat).toBe(7200);
    const ending = { id: 'session-2', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const short = verifyToken(createToken('user-1', 'viewer', undefined, ending, 7200));
    expect(short!.exp).toBeLessThanOrEqual(Math.floor(Date.parse(ending.expiresAt) / 1000));
  });

  it('rejects an empty string', async () => {
    expect(verifyToken('')).toBeNull();
  });

  it('rejects a totally invalid string', async () => {
    expect(verifyToken('not-a-jwt-at-all')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// API key unit tests
// ---------------------------------------------------------------------------

describe ('API Key — generate / validate / revoke / list', () => {
  beforeEach(async () => {
    await clearApiKeys();
  });

  it ('generateApiKey returns a key starting with "rk_"', async () => {
    const result = await generateApiKey('test-key', 'user-1', 'admin');
    expect(result.key).toMatch(/^rk_[a-f0-9]{64}$/);
  });

  it ('generateApiKey returns info with correct metadata', async () => {
    const result = await generateApiKey('my-key', 'user-2', 'analyst');
    expect(result.info.name).toBe('my-key');
    expect(result.info.userId).toBe('user-2');
    expect(result.info.role).toBe('analyst');
    expect(result.info.id).toBeDefined();
    expect(result.info.createdAt).toBeDefined();
    expect(result.info.lastUsedAt).toBeNull();
    expect(result.info.expiresAt).toBeNull();
  });

  it('validateApiKey returns info for a valid key', async () => {
    const { key } = await generateApiKey('test', 'user-1', 'viewer');
    const info = await validateApiKey(key);
    expect(info).not.toBeNull();
    expect(info!.name).toBe('test');
    expect(info!.role).toBe('viewer');
  });

  it('validateApiKey updates lastUsedAt on validation', async () => {
    const { key } = await generateApiKey('test', 'user-1', 'viewer');
    const info = await validateApiKey(key);
    expect(info).not.toBeNull();
    expect(info!.lastUsedAt).not.toBeNull();
  });

  it ('validateApiKey returns null for an unknown key', async () => {
    expect(await validateApiKey('rk_nonexistent')).toBeNull();
  });

  it('validateApiKey returns null for an expired key', async () => {
    // Create a key that expired in the past
    const { key } = await generateApiKey('expired', 'user-1', 'admin', '2020-01-01T00:00:00Z');
    expect(await validateApiKey(key)).toBeNull();
  });

  it('revokeApiKey returns true and removes a valid key', async () => {
    const { key, info } = await generateApiKey('to-revoke', 'user-1', 'admin');
    expect(await revokeApiKey(info.id)).toBe(true);
    expect(await validateApiKey(key)).toBeNull();
  });

  it ('revokeApiKey returns false for an unknown ID', async () => {
    expect(await revokeApiKey('nonexistent-id')).toBe(false);
  });

  it ('listApiKeys returns all keys when no userId is given', async () => {
    await generateApiKey('key-a', 'user-1', 'admin');
    await generateApiKey('key-b', 'user-2', 'viewer');
    const all = await listApiKeys();
    expect(all).toHaveLength(2);
  });

  it ('listApiKeys filters by userId', async () => {
    await generateApiKey('key-a', 'user-1', 'admin');
    await generateApiKey('key-b', 'user-2', 'viewer');
    await generateApiKey('key-c', 'user-1', 'analyst');
    const user1Keys = await listApiKeys('user-1');
    expect(user1Keys).toHaveLength(2);
    expect(user1Keys.every((k) => k.userId === 'user-1')).toBe(true);
  });

  it ('clearApiKeys removes all keys', async () => {
    await generateApiKey('key-a', 'user-1', 'admin');
    await generateApiKey('key-b', 'user-2', 'viewer');
    await clearApiKeys();
    expect(await listApiKeys()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// RBAC unit tests
// ---------------------------------------------------------------------------

describe('RBAC — role checks', () => {
  it('isValidRole accepts admin, analyst, viewer', async () => {
    expect(isValidRole('admin')).toBe(true);
    expect(isValidRole('analyst')).toBe(true);
    expect(isValidRole('viewer')).toBe(true);
  });

  it('isValidRole rejects invalid strings', async () => {
    expect(isValidRole('superadmin')).toBe(false);
    expect(isValidRole('')).toBe(false);
    expect(isValidRole('ADMIN')).toBe(false);
  });

  it('hasMinRole: admin ≥ all roles', async () => {
    expect(hasMinRole('admin', 'admin')).toBe(true);
    expect(hasMinRole('admin', 'analyst')).toBe(true);
    expect(hasMinRole('admin', 'viewer')).toBe(true);
  });

  it('hasMinRole: analyst ≥ analyst and viewer but not admin', async () => {
    expect(hasMinRole('analyst', 'analyst')).toBe(true);
    expect(hasMinRole('analyst', 'viewer')).toBe(true);
    expect(hasMinRole('analyst', 'admin')).toBe(false);
  });

  it('hasMinRole: viewer ≥ viewer only', async () => {
    expect(hasMinRole('viewer', 'viewer')).toBe(true);
    expect(hasMinRole('viewer', 'analyst')).toBe(false);
    expect(hasMinRole('viewer', 'admin')).toBe(false);
  });

});

// ---------------------------------------------------------------------------
// Auth middleware integration tests (using a minimal Fastify server)
// ---------------------------------------------------------------------------

describe('Auth middleware — Fastify integration', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify({ logger: false });

    // Protected route requiring auth
    app.get('/protected', {
      preHandler: authMiddleware,
    }, async (request, reply) => {
      const user = (request as typeof request & { user: AuthUser }).user;
      return reply.send({ userId: user.id, role: user.role });
    });

    // Optional auth route
    app.get('/optional', {
      preHandler: optionalAuth,
    }, async (request, reply) => {
      const user = (request as typeof request & { user?: AuthUser }).user;
      return reply.send({ authenticated: !!user, userId: user?.id ?? null });
    });

    // Admin-only route
    app.get('/admin-only', {
      preHandler: [authMiddleware, requireRole('admin')],
    }, async (_request, reply) => {
      return reply.send({ secret: 'admin-data' });
    });

    // Analyst-or-above route
    app.get('/analyst-up', {
      preHandler: [authMiddleware, requireRole('analyst')],
    }, async (_request, reply) => {
      return reply.send({ data: 'analyst-data' });
    });

    await app.ready();
  });

  afterAll (async () => {
    await app.close();
  });

  beforeEach (async () => {
    await clearApiKeys();
  });

  it ('rejects request without auth header with 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/protected' });
    expect(res.statusCode).toBe(401);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Unauthorized');
  });

  it ('accepts request with a valid JWT Bearer token', async () => {
    const { id, token } = await signIn('admin', 'user-admin');
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.userId).toBe(id);
    expect(body.role).toBe('admin');
  });

  it('refuses a validly signed token whose session is not active, and one for an account that may not act', async () => {
    // Signed with the server's secret, but no session of that id was ever started
    const unstarted = createToken('user-admin', 'admin', 'user-admin', { id: 'no-such-session', expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { authorization: `Bearer ${unstarted}` } })).statusCode).toBe(401);
    // A real session of an account that does not exist
    const { token } = await issueSessionToken({ id: 'no-such-account', role: 'admin', username: 'ghost' }, undefined, 'password');
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(401);
  });

  it('a change of role ends the account\'s sessions: its tokens never act in the role they were issued with', async () => {
    const { id, token } = await signIn('admin', `demoted-${Date.now()}`);
    const call = () => app.inject({ method: 'GET', url: '/protected', headers: { authorization: `Bearer ${token}` } });
    expect(JSON.parse((await call()).payload).role).toBe('admin');
    await updateUser(id, { role: 'viewer' });
    expect((await call()).statusCode).toBe(401);
  });

  it ('rejects request with an invalid JWT', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: 'Bearer invalid.token.here' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('accepts request with a valid API key, as its owner is now', async () => {
    const owner = await createUser({ username: `key-owner-${Date.now()}`, email: `owner-${Date.now()}@example.com`, password: 'A-long-enough-passw0rd!', role: 'analyst' });
    const { key } = await generateApiKey('test-key', owner.id, 'analyst');
    const call = () => app.inject({ method: 'GET', url: '/protected', headers: { 'x-api-key': key } });
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.payload)).toMatchObject({ userId: owner.id, role: 'analyst' });

    // demoted: the key follows the owner's lower role
    await updateUser(owner.id, { role: 'viewer' });
    expect(JSON.parse((await call()).payload).role).toBe('viewer');
    // disabled, then deleted: the key stops working
    await updateUser(owner.id, { status: 'disabled' });
    expect((await call()).statusCode).toBe(401);
    await updateUser(owner.id, { status: 'active' });
    expect((await call()).statusCode).toBe(200);
    await deleteUser(owner.id);
    expect((await call()).statusCode).toBe(401);
  });

  it('a key whose owner is not a user (never stored) is refused', async () => {
    const { key } = await generateApiKey('orphan', 'no-such-user', 'admin');
    expect((await app.inject({ method: 'GET', url: '/protected', headers: { 'x-api-key': key } })).statusCode).toBe(401);
  });

  it ('rejects request with an invalid API key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { 'x-api-key': 'rk_invalid_key' },
    });
    expect(res.statusCode).toBe(401);
  });

  it ('optional auth passes without credentials and sets user to null', async () => {
    const res = await app.inject({ method: 'GET', url: '/optional' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.authenticated).toBe(false);
    expect(body.userId).toBeNull();
  });

  it ('optional auth decorates user when valid token is given', async () => {
    const { id, token } = await signIn('viewer', 'user-viewer');
    const res = await app.inject({
      method: 'GET',
      url: '/optional',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.authenticated).toBe(true);
    expect(body.userId).toBe(id);
  });

  // RBAC integration
  it ('admin can access admin-only route', async () => {
    const token = (await signIn('admin', 'user-admin')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.secret).toBe('admin-data');
  });

  it('viewer cannot access admin-only route (403)', async () => {
    const token = (await signIn('viewer', 'user-viewer')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Forbidden');
  });

  it('analyst cannot access admin-only route (403)', async () => {
    const token = (await signIn('analyst', 'user-analyst')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/admin-only',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it ('analyst can access analyst-or-above route', async () => {
    const token = (await signIn('analyst', 'user-analyst')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/analyst-up',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it ('admin can access analyst-or-above route', async () => {
    const token = (await signIn('admin', 'user-admin')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/analyst-up',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('viewer cannot access analyst-or-above route (403)', async () => {
    const token = (await signIn('viewer', 'user-viewer')).token;
    const res = await app.inject({
      method: 'GET',
      url: '/analyst-up',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it ('requireRole rejects unauthenticated request with 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/admin-only' });
    expect(res.statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Auth routes integration tests (login, refresh, me, API key CRUD)
// ---------------------------------------------------------------------------

describe('Auth routes — /api/v1/auth/*  and  /api/v1/api-keys/*', () => {
  let app: FastifyInstance;
  /** Real accounts in the store, one per role, as first-run setup and invitations make them. */
  const PASSWORDS = { admin: 'Admin-account-passw0rd!', analyst: 'Analyst-account-passw0rd!', viewer: 'Viewer-account-passw0rd!' } as const;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    await registerAuthRoutes(app);
    await app.ready();
    for (const role of ['admin', 'analyst', 'viewer'] as const) {
      await createUser({ username: role, email: `${role}@example.com`, password: PASSWORDS[role], role });
    }
  });

  afterAll (async () => {
    await app.close();
  });

  beforeEach (async () => {
    await clearApiKeys();
  });

  // ── Login ──────────────────────────────────────────────────────────────────

  it ('POST /api/v1/auth/login succeeds with valid admin credentials', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data).toBeDefined();
    expect(body.data.token).toBeDefined();
    expect(body.data.user.role).toBe('admin');
    expect(body.data.user.username).toBe('admin');
  });

  it ('POST /api/v1/auth/login succeeds with analyst credentials', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'analyst', password: PASSWORDS.analyst },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data.user.role).toBe('analyst');
  });

  it ('POST /api/v1/auth/login rejects wrong password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe('Unauthorized');
  });

  it ('POST /api/v1/auth/login rejects unknown user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'nobody', password: 'nothing' },
    });
    expect(res.statusCode).toBe(401);
  });

  it ('POST /api/v1/auth/login returns 400 with missing fields', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  // ── Refresh ────────────────────────────────────────────────────────────────

  it ('POST /api/v1/auth/refresh returns a new token', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data.token).toBeDefined();
    // Verify the refreshed token is valid and carries the right claims
    const payload = verifyToken(body.data.token);
    expect(payload).not.toBeNull();
    expect(payload!.sub).toBe(loginBody.data.user.id);
    expect(payload!.role).toBe('admin');
  });

  it ('POST /api/v1/auth/refresh rejects without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
    });
    expect(res.statusCode).toBe(401);
  });

  // ── Me ─────────────────────────────────────────────────────────────────────

  it ('GET /api/v1/auth/me returns current user info', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'viewer', password: PASSWORDS.viewer },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data.role).toBe('viewer');
    expect(body.data.username).toBe('viewer');
    expect(body.data.authMethod).toBe('jwt');
  });

  it ('GET /api/v1/auth/me rejects without auth', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
    });
    expect(res.statusCode).toBe(401);
  });

  // ── API key CRUD ───────────────────────────────────────────────────────────

  it('POST /api/v1/api-keys creates a key (admin)', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'CI Pipeline Key' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.data.key).toMatch(/^rk_/);
    expect(body.data.info.name).toBe('CI Pipeline Key');
  });

  it ('POST /api/v1/api-keys returns 400 without name', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it ('GET /api/v1/api-keys lists keys for admin', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    // Create a key first
    await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'list-test-key' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/api-keys',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    expect(body.total).toBeGreaterThanOrEqual(1);
  });

  it ('DELETE /api/v1/api-keys/:id revokes a key', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/api-keys',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'to-delete' },
    });
    const createBody = JSON.parse(createRes.payload);
    const info = createBody.data.info;

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/api-keys/${info.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(deleteRes.statusCode).toBe(200);
    const body = JSON.parse(deleteRes.payload);
    expect(body.message).toBe('API key revoked');
  });

  it ('DELETE /api/v1/api-keys/:id returns 404 for unknown id', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'admin', password: PASSWORDS.admin },
    });
    const loginBody = JSON.parse(loginRes.payload);
    const token = loginBody.data.token;

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/api-keys/nonexistent',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
  });
});
