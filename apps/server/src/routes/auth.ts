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
import { generateApiKey, listApiKeys, revokeApiKey } from '../middleware/api-keys.js';
import { requireRole } from '../middleware/rbac.js';
import type { Role } from '../middleware/rbac.js';
import { authenticateUser, findUserById } from '../middleware/users.js';
import { hashPassword, verifyPassword } from '../middleware/passwords.js';
import { store } from '../store.js';
import * as S from '../schemas.js';
import type { User } from '../middleware/users.js';
import { getSession, listUserSessions, revokeSession, revokeUserSessions } from '../middleware/sessions.js';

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

    // 1. Try real (store-backed) users first
    const realUser = await authenticateUser(username, password);
    if (realUser) {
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
  // POST /api/v1/api-keys
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Create a new API key.
   *
   * Requires `admin` role. The raw key is returned only once.
   */
  app.post<{ Body: CreateApiKeyBody }>('/api/v1/api-keys', {
    preHandler: [authMiddleware, requireRole('admin')],
    schema: {
      body: {
        type: 'object', required: ['name'], additionalProperties: false,
        properties: { name: S.shortText, expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] } },
      },
    },
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const { name, expiresAt } = request.body ?? {};

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return reply.status(400).send({
        error: 'Bad request',
        message: '"name" is required and must be a non-empty string',
      });
    }

    const result = await generateApiKey(name.trim(), user.id, user.role, expiresAt);

    return reply.status(201).send({
      data: {
        id: result.info.id,
        key: result.key,
        info: result.info,
      },
      message: 'API key created — store the key securely, it will not be shown again',
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // GET /api/v1/api-keys
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * List API key metadata.
   *
   * Admins see all keys; other roles see only their own.
   */
  app.get('/api/v1/api-keys', {
    preHandler: authMiddleware,
  }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;

    const keys = user.role === 'admin'
      ? await listApiKeys()
      : await listApiKeys(user.id);

    return reply.status(200).send({
      data: keys,
      total: keys.length,
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // DELETE /api/v1/api-keys/:id
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Revoke an API key by its ID.
   *
   * Requires `admin` role.
   */
  app.delete<{ Params: { id: string } }>('/api/v1/api-keys/:id', {
    preHandler: [authMiddleware, requireRole('admin')],
  }, async (request, reply) => {
    const { id } = request.params;

    const revoked = await revokeApiKey(id);

    if (!revoked) {
      return reply.status(404).send({
        error: 'Not found',
        message: `API key with id '${id}' not found`,
      });
    }

    return reply.status(200).send({
      data: { id },
      message: 'API key revoked',
    });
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

  /**
   * Return active sessions for the current user.
   *
   * Since the server uses stateless JWT tokens, the current request
   * represents the only "session." This endpoint returns a single
   * entry representing the active session.
   */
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
