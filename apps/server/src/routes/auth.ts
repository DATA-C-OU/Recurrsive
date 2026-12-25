/**
 * @module @recurrsive/server/routes/auth
 *
 * Authentication and API key management routes.
 *
 * Provides login, token refresh, and user info endpoints, plus CRUD
 * operations for API keys. Every account is a real one: the first is made
 * by first-run setup, the others by invitation or SSO.
 *
 * @packageDocumentation
 */

import { createHmac, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { createLogger, inTextOrder } from '@recurrsive/core';
import { createToken, issueSessionToken, authMiddleware } from '../middleware/auth.js';
import type { AuthUser } from '../middleware/auth.js';
import { type ApiKeyInfo, findApiKey, generateApiKey, listApiKeys, MAX_API_KEYS_PER_USER, revokeApiKey } from '../middleware/api-keys.js';
import type { Role } from '../middleware/rbac.js';
import { accountMayAct, authenticateUser, findAccountByLogin, findUserById } from '../middleware/users.js';
import { hashPassword, verifyPassword } from '../middleware/passwords.js';
import { store } from '../store.js';
import * as S from '../schemas.js';
import type { User } from '../middleware/users.js';
import { getSession, listUserSessions, revokeSession, revokeUserSessions } from '../middleware/sessions.js';
import { loginRetryAfter, recordLoginFailure, recordLoginSuccess, throttleSubject } from '../middleware/login-throttle.js';
import { issueSocketTicket, SOCKET_TICKET_TTL_SECONDS } from '../ws/tickets.js';

const logger = createLogger({ context: { component: 'server:routes:auth' } });

/** Keys the hash below with a value of this process only: a hash of a short typed text cannot be looked up in a dictionary. */
const TYPED_NAME_KEY = randomBytes(32);

/**
 * Who a sign-in attempt was for, as the logs say it: the account's id when the
 * typed name resolves to one, else a short keyed hash of what was typed. The
 * typed text itself is never logged: people type passwords into the username
 * field.
 */
function attemptLabel(accountId: string | undefined, typed: string): string {
  return accountId ? `account ${accountId}` : `an unknown name (#${createHmac('sha256', TYPED_NAME_KEY).update(typed.trim().toLowerCase()).digest('hex').slice(0, 12)})`;
}

/** The 429 an attempt gets while its account or its address is over the limit. */
function throttled(retryAfter: number) {
  return {
    error: 'Too Many Requests',
    message: `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfter / 60)} minute${retryAfter > 60 ? 's' : ''}.`,
    code: 'LOGIN_THROTTLED' as const,
    retryAfter,
  };
}

/** A key as a list shows it, its owner named: never the key itself. */
interface OwnedApiKey extends ApiKeyInfo { owner: string | null }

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
   * Authenticates an account of the store (made by first-run setup or an invitation).
   */
  app.post<{ Body: LoginBody }>('/api/v1/auth/login', {
    schema: {
      body: {
        type: 'object', required: ['username', 'password'], additionalProperties: false,
        properties: { username: { type: 'string', minLength: 1, maxLength: 254, description: 'Or the account’s email' }, password: S.existingPassword },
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

    // Too many failed attempts for this account (whichever of its names was typed) or from this address:
    // refuse before checking anything
    const account = await findAccountByLogin(username);
    const subject = throttleSubject(account?.id, username);
    const retryAfter = loginRetryAfter(subject, request.ip);
    if (retryAfter > 0) {
      logger.warn(`Login refused for ${attemptLabel(account?.id, username)} from ${request.ip}: too many failed attempts`);
      return reply.status(429).header('Retry-After', retryAfter).send(throttled(retryAfter));
    }

    // 1. Try real (store-backed) users first
    const realUser = await authenticateUser(username, password);
    if (realUser) {
      recordLoginSuccess(subject, request.ip);
      const { token } = await issueSessionToken({ id: realUser.id, role: realUser.role as Role, username: realUser.username }, request, 'password');
      logger.info(`User '${realUser.username}' logged in successfully (store)`);
      return reply.status(200).send({
        data: {
          token,
          user: realUser,
        },
      });
    }

    recordLoginFailure(subject, request.ip);
    logger.info(`Failed login attempt for ${attemptLabel(account?.id, username)} from ${request.ip}`);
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
   * Accepts a valid (non-expired) session token and issues a fresh one with
   * a new `iat` and `exp`, carrying the account's role and name as they are
   * now (never the old token's), and only while the account may act.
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
    const account = await findUserById(user.id);
    if (!account || !accountMayAct(account)) {
      return reply.status(401).send({ error: 'Unauthorized', message: 'This account can no longer sign in' });
    }
    const role: Role = account.role;
    const token = createToken(account.id, role, account.username, session);

    return reply.status(200).send({
      data: {
        token,
        user: {
          id: account.id,
          role,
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

    // A signed token whose account is not in the store: say what the token says
    return reply.status(200).send({
      data: {
        id: user.id,
        role: user.role,
        authMethod: user.authMethod,
        displayName: user.username ?? user.id,
        username: user.username ?? user.id,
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
        properties: { name: S.shortText, expiresAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }], description: 'When it stops working: never when not given' } },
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
    // The key as the list shows it, its owner named
    const info: OwnedApiKey = { ...result.info, owner: (await findUserById(user.id))?.username ?? null };

    return reply.status(201).send({
      data: { id: info.id, key: result.key, info },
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
    schema: { querystring: { type: 'object', additionalProperties: false, properties: { all: { type: 'boolean', description: 'Everyone’s, for an admin' } } } },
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
      .map((k): OwnedApiKey => ({ ...k, owner: owners.get(k.userId) ?? null }))
      .sort((a, b) => inTextOrder(b.createdAt, a.createdAt));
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
   * updating to the new one; wrong current passwords are throttled as
   * sign-ins are (the same counters: a stolen session cannot guess the
   * password it would need to take the account over).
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

    // Verify the current password, as a sign-in is: throttled on the account and the address
    const subject = throttleSubject(storeUser.id, storeUser.username);
    const retryAfter = loginRetryAfter(subject, request.ip);
    if (retryAfter > 0) {
      logger.warn(`Password change refused for ${attemptLabel(storeUser.id, storeUser.username)} from ${request.ip}: too many failed attempts`);
      return reply.status(429).header('Retry-After', retryAfter).send(throttled(retryAfter));
    }
    const valid = await verifyPassword(currentPassword, storeUser.passwordHash, storeUser.passwordSalt);
    if (!valid) {
      recordLoginFailure(subject, request.ip);
      logger.info(`Wrong current password for ${attemptLabel(storeUser.id, storeUser.username)} from ${request.ip}`);
      return reply.status(401).send({
        error: 'Unauthorized',
        message: 'Current password is incorrect',
      });
    }
    recordLoginSuccess(subject, request.ip);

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
    return reply.status(201).send({ data: { ticket, expires_in: SOCKET_TICKET_TTL_SECONDS } });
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
