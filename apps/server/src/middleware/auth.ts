/**
 * @module @recurrsive/server/middleware/auth
 *
 * JWT and API key authentication middleware for the Recurrsive API server.
 *
 * JWT tokens are created and verified using HMAC-SHA256 via Node.js
 * `crypto` — no external JWT library is used. API key authentication
 * delegates to the {@link @recurrsive/server/middleware/api-keys} module.
 *
 * Two authentication methods are supported:
 * 1. `Authorization: Bearer <jwt-token>`
 * 2. `X-API-Key: <api-key>`
 *
 * @packageDocumentation
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest, FastifyReply, preHandlerHookHandler, onRequestHookHandler } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { hasMinRole, type Role } from './rbac.js';
import { accountMayAct, findUserById } from './users.js';
import { API_KEY_PREFIX, validateApiKey } from './api-keys.js';
import { agentOf, PASS_PREFIX } from '../agents/grants.js';
import { isFromWithin } from '../within.js';
import { activeSession, startSession } from './sessions.js';
import type { Session } from './sessions.js';

const logger = createLogger({ context: { component: 'server:middleware:auth' } });

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

let jwtSecret: string | undefined;

/**
 * HMAC-SHA256 signing secret. Production requires a strong `JWT_SECRET`
 * (enforced at startup by `assertSecureConfig`). Outside production an unset
 * secret becomes a random per-process value, so no two instances ever share
 * a guessable key; tokens then last until the process restarts.
 */
function getJwtSecret(): string {
  if (jwtSecret) return jwtSecret;
  const configured = process.env['JWT_SECRET'];
  if (configured) {
    jwtSecret = configured;
  } else if (process.env['NODE_ENV'] === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  } else {
    jwtSecret = randomBytes(32).toString('hex');
    logger.warn('JWT_SECRET not set: using a random per-process secret (tokens are invalidated on restart).');
  }
  return jwtSecret;
}

/** Default token lifetime in seconds (1 hour). */
const TOKEN_TTL_SECONDS = 3600;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Payload embedded within a JWT token. */
export interface TokenPayload {
  /** Subject — the user ID. */
  sub: string;
  /** The user's role. */
  role: Role;
  /** Issued-at timestamp (Unix seconds). */
  iat: number;
  /** Expiry timestamp (Unix seconds). */
  exp: number;
  /** The account's username when it has one. */
  username?: string;
  /** The server-side session: a token acts only while its session is active, for the account as it is now. */
  sid: string;
}

/** Shape of the `user` object decorated onto Fastify requests. */
export interface AuthUser {
  /** User ID (from `sub` claim or API key owner). */
  id: string;
  /** Role derived from the token or API key. */
  role: Role;
  /** Authentication method used. */
  authMethod: 'jwt' | 'api-key' | 'agent';
  /** Username (present when authenticated via JWT with a username claim). */
  username?: string;
  /** Session id for session-backed JWTs. */
  sessionId?: string;
  /** The API key's id when the request was made with one. */
  apiKeyId?: string;
}

// ---------------------------------------------------------------------------
// Base64-URL helpers
// ---------------------------------------------------------------------------

/**
 * Encode a buffer or string to base64url (no padding).
 *
 * @param input - Data to encode.
 * @returns Base64url-encoded string.
 */
function base64UrlEncode(input: string | Buffer): string {
  const b64 = Buffer.from(input).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decode a base64url string to a UTF-8 string.
 *
 * @param input - Base64url-encoded string.
 * @returns Decoded UTF-8 string.
 */
function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf-8');
}

// ---------------------------------------------------------------------------
// HMAC-SHA256 JWT implementation
// ---------------------------------------------------------------------------

/**
 * Sign a JWT header+payload pair.
 *
 * @param headerPayload - The `header.payload` portion to sign.
 * @returns The HMAC-SHA256 signature as a base64url string.
 */
function sign(headerPayload: string): string {
  const sig = createHmac('sha256', getJwtSecret()).update(headerPayload).digest();
  return base64UrlEncode(sig);
}

/**
 * Create a signed token for a session. Every token is a session's: it acts
 * only while the session is active, for its account as the account is now,
 * and never past the session's own expiry.
 *
 * @param userId - The account (`sub` claim).
 * @param role - The account's role when the token is issued.
 * @param username - The account's username, when it has one.
 * @param session - The session the token belongs to (`sid` claim) and when it expires.
 * @param ttlSeconds - Token time-to-live in seconds (default: TOKEN_TTL_SECONDS).
 * @returns A signed `header.payload.signature` JWT string.
 */
export function createToken(
  userId: string,
  role: Role,
  username: string | undefined,
  session: { id: string; expiresAt: string },
  ttlSeconds = TOKEN_TTL_SECONDS,
): string {
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.min(now + ttlSeconds, Math.floor(Date.parse(session.expiresAt) / 1000));
  const tokenPayload: TokenPayload = { sub: userId, role, iat: now, exp, sid: session.id, ...(username ? { username } : {}) };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(tokenPayload));
  const signature = sign(`${header}.${payload}`);
  return `${header}.${payload}.${signature}`;
}

/**
 * Verify and decode a JWT token.
 *
 * Checks the HMAC-SHA256 signature using timing-safe comparison,
 * then verifies the `exp` claim.
 *
 * @param token - The raw JWT string.
 * @returns The decoded {@link TokenPayload} or `null` if invalid/expired.
 */
export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [header, payload, signature] = parts as [string, string, string];

  // Verify signature
  const expectedSig = sign(`${header}.${payload}`);

  // Timing-safe comparison
  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  // Decode payload
  try {
    const decoded = JSON.parse(base64UrlDecode(payload)) as TokenPayload;

    // Validate required fields
    if (
      typeof decoded.sub !== 'string' ||
      typeof decoded.role !== 'string' ||
      typeof decoded.iat !== 'number' ||
      typeof decoded.exp !== 'number' ||
      typeof decoded.sid !== 'string'
    ) {
      return null;
    }

    // Check expiry
    const now = Math.floor(Date.now() / 1000);
    if (decoded.exp <= now) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Request authentication helpers
// ---------------------------------------------------------------------------

/**
 * Extract auth credentials from a Fastify request.
 *
 * @param request - The incoming Fastify request.
 * @returns An {@link AuthUser} or `null` if no valid credentials found.
 */
async function authenticateRequest(request: FastifyRequest): Promise<AuthUser | null> {
  // A bearer token is the credential when one is sent: an invalid one is refused, not passed over for a key
  const authHeader = request.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    // Many clients know one way to send a credential: an API key is told by how it begins, and taken there too
    if (token.startsWith(API_KEY_PREFIX)) return userOfApiKey(token);
    if (token.startsWith(PASS_PREFIX.access)) return userOfAgent(token, request);
    return userOfToken(token);
  }
  const apiKey = request.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.length > 0) return userOfApiKey(apiKey);
  return null;
}

/**
 * Who a bearer token acts for. A token dies with its session (logout, revocation, expiry) and acts
 * for the account as it is now: not at all once it may not act, never in a role it no longer has.
 */
async function userOfToken(token: string): Promise<AuthUser | null> {
  const payload = verifyToken(token);
  if (!payload || !(await activeSession(payload.sid))) return null;
  const account = await findUserById(payload.sub);
  if (!account || !accountMayAct(account)) return null;
  return {
    id: payload.sub,
    role: account.role,
    authMethod: 'jwt',
    ...(account.username ? { username: account.username } : {}),
    sessionId: payload.sid,
  };
}

/** Who an agent acts for: the person who let it, as they are now, and with no more than it was given. */
async function userOfAgent(token: string, request: FastifyRequest): Promise<AuthUser | null> {
  const agent = await agentOf(token);
  // One that may use the tools gets in where they are, and by what the server does for it there
  if (agent?.opens === 'tools' && request.routeOptions.url !== '/mcp' && !isFromWithin(request.headers)) return null;
  const person = agent && (await findUserById(agent.userId));
  if (!agent || !person || !accountMayAct(person)) return null;
  return {
    id: person.id,
    role: hasMinRole(person.role, agent.role) ? agent.role : person.role,
    ...(person.username ? { username: person.username } : {}),
    authMethod: 'agent',
  };
}

/**
 * Who an API key acts for: its owner, as the owner is now. Not at all once the owner is deleted
 * or disabled, and never above the owner's current role.
 */
async function userOfApiKey(apiKey: string): Promise<AuthUser | null> {
  const keyInfo = await validateApiKey(apiKey);
  if (!keyInfo) return null;
  const owner = await findUserById(keyInfo.userId);
  if (!owner || !accountMayAct(owner)) return null;
  const ownerRole = owner.role as Role;
  return {
    id: keyInfo.userId,
    role: hasMinRole(ownerRole, keyInfo.role) ? keyInfo.role : ownerRole,
    ...(owner.username ? { username: owner.username } : {}),
    authMethod: 'api-key',
    apiKeyId: keyInfo.id,
  };
}

// ---------------------------------------------------------------------------
// Fastify preHandler hooks
// ---------------------------------------------------------------------------

/**
 * Mandatory authentication middleware.
 *
 * Decorates `request.user` with an {@link AuthUser} on success.
 * Responds with 401 Unauthorized on failure.
 *
 * @example
 * ```ts
 * app.get('/api/v1/me', { preHandler: authMiddleware }, handler);
 * ```
 */
export const authMiddleware: preHandlerHookHandler = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  // Already authenticated by the global onRequest hook.
  if ((request as FastifyRequest & { user?: AuthUser }).user) return;

  const user = await authenticateRequest(request);

  if (!user) {
    logger.debug(`Authentication failed for ${request.method} ${request.url}`);
    reply.code(401).send({
      error: 'Unauthorized',
      message: 'Valid authentication required — use Authorization: Bearer <token> or X-API-Key header',
    });
    return;
  }

  // Decorate the request
  (request as FastifyRequest & { user: AuthUser }).user = user;
};

/**
 * Optional authentication middleware.
 *
 * Decorates `request.user` with an {@link AuthUser} if valid credentials
 * are present, but does **not** reject the request if they are absent
 * or invalid.
 *
 * @example
 * ```ts
 * app.get('/api/v1/public', { preHandler: optionalAuth }, handler);
 * ```
 */
export const optionalAuth: preHandlerHookHandler & onRequestHookHandler = async (
  request: FastifyRequest,
  _reply: FastifyReply,
) => {
  const user = await authenticateRequest(request);

  if (user) {
    (request as FastifyRequest & { user: AuthUser }).user = user;
  }
};

/**
 * Start a server-side session for a person and return its first token.
 * Use for every interactive sign-in (password, SSO, setup, invite).
 */
export async function issueSessionToken(
  user: { id: string; role: Role; username?: string },
  request: FastifyRequest | undefined,
  method: Session['method'],
  provider?: string,
): Promise<{ token: string; session: Session }> {
  const session = await startSession(user, request, method, provider);
  const token = createToken(user.id, user.role, user.username, session);
  // The request that opened the session is that account's from here on: the audit trail names who signed in
  if (request) {
    (request as FastifyRequest & { user?: AuthUser }).user = { id: user.id, role: user.role, authMethod: 'jwt', ...(user.username ? { username: user.username } : {}), sessionId: session.id };
  }
  return { token, session };
}
