/**
 * @module @recurrsive/server/routes/auth
 *
 * Authentication and API key management routes.
 *
 * Provides login, token refresh, and user info endpoints, plus CRUD
 * operations for API keys. Demo users available for development
 * (only with ALLOW_DEMO_USERS=true outside production).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { createToken, issueSessionToken, authMiddleware } from '../middleware/auth.js';
import type { AuthUser } from '../middleware/auth.js';
import { findApiKey, generateApiKey, listApiKeys, MAX_API_KEYS_PER_USER, revokeApiKey } from '../middleware/api-keys.js';
import type { Role } from '../middleware/rbac.js';
import { authenticateUser, findUserById } from '../middleware/users.js';
import { hashPassword, verifyPassword } from '../middleware/passwords.js';
import { store } from '../store.js';
import * as S from '../schemas.js';
import type { User } from '../middleware/users.js';
import { getSession, listUserSessions, revokeSession, revokeUserSessions } from '../middleware/sessions.js';
import { loginRetryAfter, recordLoginFailure, recordLoginSuccess } from '../middleware/login-throttle.js';
import { issueSocketTicket, SOCKET_TICKET_TTL_SECONDS } from '../ws/tickets.js';

const logger = createLogger({ context: { component: 'server:routes:auth' } });

// ---------------------------------------------------------------------------
// Demo users (hardcoded — never for production)
// ---------------------------------------------------------------------------

interface DemoUser {
  id: string;
  username: string;
  password: string;
  role: Role;
  displayName: string;
}

const _ALL_DEMO_USERS: DemoUser[] = [
  { id: 'user-admin', username: 'admin', password: 'admin', role: 'admin', displayName: 'Admin User' },
  { id: 'user-analyst', username: 'analyst', password: 'analyst', role: 'analyst', displayName: 'Analyst User' },
  { id: 'user-viewer', username: 'viewer', password: 'viewer', role: 'viewer', displayName: 'Viewer User' },
];

/**
 * Demo users exist only when explicitly enabled outside production
 * (ALLOW_DEMO_USERS=true). Production refuses to start with that flag
 * (see config/security.ts), so they can never be reached there.
 */
const DEMO_USERS: DemoUser[] =
  process.env['NODE_ENV'] !== 'production' && process.env['ALLOW_DEMO_USERS'] === 'true'
    ? _ALL_DEMO_USERS
    : [];

if (DEMO_USERS.length > 0) {
  logger.warn('Demo users admin/analyst/viewer are enabled (ALLOW_DEMO_USERS=true). Never use this outside local development.');
}

// ---------------------------------------------------------------------------
// Request body types
// ---------------------------------------------------------------------------

interface LoginBody {
  username: string;
  password: string;
}

interface CreateApiKeyBody {
  name: string;
  expiresAt?: string | null;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register authentication and API key management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  // ───────────────────────────────────────────────────────────────────────────
  // POST /api/v1/auth/login
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Authenticate with username/password and receive a JWT token.
   *
   * Authenticates using built-in accounts (admin/admin, analyst/analyst, viewer/viewer).
   * Demo users are available only with ALLOW_DEMO_USERS=true outside production.
   */
  app.post<{ Body: LoginBody }>('/api/v1/auth/login', {
    schema: {
      body: {
        type: 'object', required: ['username', 'password'], additionalProperties: false,
        properties: { username: { type: 'string', minLength: 1, maxLength: 254 }, password: S.existingPassword },
      },
    },
  }, async (request, reply) => {
    const { username, password } = request.body ?? {};

    if (!username || !password) {
      return reply.status(400).send({
        error: 'Bad request',
        message: 'Both "username" and "password" are required',
      });
    }

    // Too many failed attempts for this account or from this address: refuse before checking anything
    const retryAfter = loginRetryAfter(username, request.ip);
    if (retryAfter > 0) {
      logger.warn(`Login refused for '${username}' from ${request.ip}: too many failed attempts`);
      return reply.status(429).header('Retry-After', retryAfter).send({
        error: 'Too Many Requests',
        message: `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfter / 60)} minute${retryAfter > 60 ? 's' : ''}.`,
        code: 'LOGIN_THROTTLED',
      });
    }

    // 1. Try real (store-backed) users first
    const realUser = await authenticateUser(username, password);
    if (realUser) {
      recordLoginSuccess(username, request.ip);
      const { token } = await issueSessionToken({ id: realUser.id, role: realUser.role as Role, username: realUser.username }, request, 'password');
      logger.info(`User '${realUser.username}' logged in successfully (store)`);
      return reply.status(200).send({
        data: {
          token,
          user: realUser,
        },
      });
    }

    // 2. Fall back to demo users (dev/test mode only)
    const demo = DEMO_USERS.find(
      (u) => u.username === username && u.password === password,
    );

    if (demo) {
      recordLoginSuccess(username, request.ip);
      const { token } = await issueSessionToken({ id: demo.id, role: demo.role, username: demo.username }, request, 'password');
      logger.info(`User '${demo.username}' logged in successfully (demo)`);
      return reply.status(200).send({
        data: {
          token,
          user: {
            id: demo.id,
            username: demo.username,
            role: demo.role,
            displayName: demo.displayName,
          },
        },
      });
    }

    recordLoginFailure(username, request.ip);
    logger.info(`Failed login attempt for username '${username}'`);
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Invalid username or password',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // POST /api/v1/auth/refresh
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Refresh an existing JWT token.
   *
   * Accepts a valid (non-expired) token and issues a fresh one
   * with a new `iat` and `exp`.
   */
  app.post('/api/v1/auth/refresh', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    // Only session-backed tokens can be refreshed, and never past the session's absolute expiry.
    const session = user.sessionId ? await getSession(user.sessionId) : null;
    if (!session || session.revokedAt) {
      return reply.status(401).send({ error: 'Unauthorized', message: 'This token cannot be refreshed; sign in again' });
    }
    const token = createToken(user.id, user.role, undefined, user.username, { sid: session.id, notAfterMs: Date.parse(session.expiresAt) });

    return reply.status(200).send({
      data: {
        token,
        user: {
          id: user.id,
          role: user.role,
        },
      },
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // GET /api/v1/auth/me
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Return the current authenticated user's information.
   */
  app.get('/api/v1/auth/me', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;

    // Look up real user from store first
    const storeUser = await findUserById(user.id);
    if (storeUser) {
      return reply.status(200).send({
        data: {
          id: storeUser.id,
          role: storeUser.role,
          authMethod: user.authMethod,
          displayName: storeUser.displayName,
          username: storeUser.username,
          email: storeUser.email,
        },
      });
    }

    // Fall back to demo users
    const demo = DEMO_USERS.find((u) => u.id === user.id);

    return reply.status(200).send({
      data: {
        id: user.id,
        role: user.role,
        authMethod: user.authMethod,
        displayName: demo?.displayName ?? user.id,
        username: demo?.username ?? user.id,
      },
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // API keys: personal, like personal access tokens
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Create an API key for yourself (any role). It acts for you as you are when
   * it is used: never above your current role, and not at all once you are
   * disabled. Created only by a signed-in person (a key cannot mint keys); the
   * raw key is returned once.
   */
  app.post<{ Body: CreateApiKeyBody }>('/api/v1/api-keys', {
    preHandler: [authMiddleware],
    config: { access: 'viewer' },
    schema: {
      body: {
        type: 'object', required: ['name'], additionalProperties: false,
        properties: { name: S.shortText, expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] } },
      },
    },
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const { name, expiresAt } = request.body ?? {};

    if (user.authMethod === 'api-key') {
      return reply.status(403).send({ error: 'Forbidden', message: 'API keys are created by a person signed in, not with another key.' });
    }
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return reply.status(400).send({ error: 'Bad Request', message: 'Field "name" is required and cannot be blank.' });
    }
    if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
      return reply.status(400).send({ error: 'Bad Request', message: 'Field "expiresAt" must be in the future.' });
    }
    if ((await listApiKeys(user.id)).length >= MAX_API_KEYS_PER_USER) {
      return reply.status(409).send({ error: 'Conflict', message: `You have ${MAX_API_KEYS_PER_USER} API keys, the most one person keeps; revoke one first.` });
    }

    const result = await generateApiKey(name.trim(), user.id, user.role, expiresAt);

    return reply.status(201).send({
      data: { id: result.info.id, key: result.key, info: result.info },
      message: 'API key created: store it now, it will not be shown again.',
    });
  });

  /**
   * Your API keys, or (`?all=true`, admins) every key in the workspace with
   * its owner, so an admin can see who holds keys and revoke any.
   */
  app.get<{ Querystring: { all?: boolean } }>('/api/v1/api-keys', {
    preHandler: authMiddleware,
    config: { access: 'viewer' },
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { all: { type: 'boolean' } } } },
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    if (request.query.all && user.role !== 'admin') {
      return reply.status(403).send({ error: 'Forbidden', message: 'Only an admin lists every API key in the workspace.' });
    }
    const keys = request.query.all ? await listApiKeys() : await listApiKeys(user.id);
    const owners = new Map<string, string | null>();
    for (const k of keys) {
      if (!owners.has(k.userId)) owners.set(k.userId, (await findUserById(k.userId))?.username ?? null);
    }
    const data = keys
      .map((k) => ({ ...k, owner: owners.get(k.userId) ?? null }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return reply.status(200).send({ data, total: data.length });
  });

  /** Revoke a key: your own, or (admins) anyone's. Another person's key is not found. */
  app.delete<{ Params: { id: string } }>('/api/v1/api-keys/:id', {
    preHandler: [authMiddleware],
    config: { access: 'viewer' },
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const { id } = request.params;
    const key = await findApiKey(id);
    if (!key || (key.userId !== user.id && user.role !== 'admin')) {
      return reply.status(404).send({ error: 'Not Found', message: `API key with id '${id}' not found` });
    }
    await revokeApiKey(id);
    return reply.status(200).send({ data: { id }, message: 'API key revoked' });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // PUT /api/v1/auth/change-password
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Change the current user's password.
   *
   * Requires authentication. Verifies the current password before
   * updating to the new one.
   */
  app.put<{ Body: { currentPassword: string; newPassword: string } }>('/api/v1/auth/change-password', {
    preHandler: authMiddleware,
    schema: {
      body: {
        type: 'object', required: ['currentPassword', 'newPassword'], additionalProperties: false,
        properties: { currentPassword: S.existingPassword, newPassword: S.newPassword },
      },
    },
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const { currentPassword, newPassword } = request.body ?? {};

    if (!currentPassword || !newPassword) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: 'Both "currentPassword" and "newPassword" are required',
      });
    }

    if (typeof newPassword !== 'string' || newPassword.length < S.PASSWORD_MIN_LENGTH) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: `New password must be at least ${S.PASSWORD_MIN_LENGTH} characters`,
      });
    }

    // Look up the store-backed user
    const storeUser = await findUserById(user.id);
    if (!storeUser) {
      return reply.status(404).send({
        error: 'Not Found',
        message: 'User not found in store',
      });
    }

    // Verify the current password
    const valid = await verifyPassword(currentPassword, storeUser.passwordHash, storeUser.passwordSalt);
    if (!valid) {
      return reply.status(401).send({
        error: 'Unauthorized',
        message: 'Current password is incorrect',
      });
    }

    // Hash and save the new password
    const { hash, salt } = await hashPassword(newPassword);
    storeUser.passwordHash = hash;
    storeUser.passwordSalt = salt;
    storeUser.updatedAt = new Date().toISOString();
    await store.set<User>('users', storeUser.id, storeUser);
    // Sign out every other session; the one that changed the password stays.
    await revokeUserSessions(storeUser.id, user.sessionId);

    logger.info(`User '${user.id}' changed their password`);
    return reply.status(200).send({
      message: 'Password changed successfully',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // GET /api/v1/auth/sessions
  // ───────────────────────────────────────────────────────────────────────────

  /** The current user's live sessions (every browser signed in), the one asking marked `current`. */
  app.get('/api/v1/auth/sessions', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const sessions = await listUserSessions(user.id);
    return reply.status(200).send({
      data: sessions.map((s) => ({
        id: s.id,
        created_at: s.createdAt,
        last_seen_at: s.lastSeenAt,
        expires_at: s.expiresAt,
        ip_address: s.ip,
        user_agent: s.userAgent,
        method: s.method,
        current: s.id === user.sessionId,
      })),
    });
  });

  // DELETE /api/v1/auth/sessions/:id — sign out one of your own sessions
  app.delete<{ Params: { id: string } }>('/api/v1/auth/sessions/:id', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const session = await getSession(request.params.id);
    if (!session || (session.userId !== user.id && user.role !== 'admin')) {
      return reply.status(404).send({ error: 'Not Found', message: 'Session not found' });
    }
    await revokeSession(session.id);
    return reply.status(204).send();
  });

  // POST /api/v1/auth/ws-ticket — a one-time ticket for the event stream (`/ws?ticket=`), for whoever asks:
  // a browser cannot send a header with a WebSocket, and a session token does not belong in an address
  app.post('/api/v1/auth/ws-ticket', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const ticket = issueSocketTicket({
      userId: user.id,
      ...(user.sessionId ? { sessionId: user.sessionId } : {}),
      ...(user.apiKeyId ? { apiKeyId: user.apiKeyId } : {}),
    });
    if (!ticket) {
      return reply.status(429).header('Retry-After', String(SOCKET_TICKET_TTL_SECONDS)).send({
        error: 'Too Many Requests',
        message: 'Too many tickets are waiting to be used. Try again in half a minute.',
        code: 'TOO_MANY_TICKETS',
      });
    }
    return reply.status(201).header('Cache-Control', 'no-store').send({ data: { ticket, expires_in: SOCKET_TICKET_TTL_SECONDS } });
  });

  // POST /api/v1/auth/logout — end the current session
  app.post('/api/v1/auth/logout', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    if (user.sessionId) await revokeSession(user.sessionId);
    return reply.status(204).send();
  });

  // POST /api/v1/auth/sessions/revoke-others — sign out everywhere else
  app.post('/api/v1/auth/sessions/revoke-others', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const revoked = await revokeUserSessions(user.id, user.sessionId);
    return reply.status(200).send({ data: { revoked } });
  });
}
