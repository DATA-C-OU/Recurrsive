/**
 * @module server/middleware/sessions
 *
 * Server-side sessions behind the JWTs. Every token issued to a person
 * carries a session id (`sid`); a request is authenticated only while that
 * session exists, is not revoked and is within its absolute lifetime.
 *
 * - Logout and "sign out other sessions" revoke immediately.
 * - Refresh issues a new token for the same session but never extends the
 *   session's absolute expiry (SESSION_MAX_AGE_HOURS, default 168 = 7 days).
 * - Password, role or status changes revoke all of the user's sessions.
 */

import type { FastifyRequest } from 'fastify';
import { generateId, nowISO, inTextOrder } from '#core';
import { store } from '../store.js';
import type { Role } from './rbac.js';

const TABLE = 'auth_sessions';
/** When each account last signed in, kept beside the accounts: a sign-in must not write over a change to its account made meanwhile. */
const LAST_SIGN_INS = 'last_sign_ins';
const LAST_SEEN_RESOLUTION_MS = 60_000;

export interface Session {
  id: string;
  userId: string;
  role: Role;
  username?: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string;
  userAgent: string;
  /** By a password, an identity provider, first-run setup, an invitation, a link to a new password, or from a terminal of the computer a personal server runs on. */
  method: 'password' | 'sso' | 'setup' | 'invite' | 'link' | 'terminal';
  /** The identity provider of an SSO sign-in. */
  provider?: string;
  revokedAt?: string;
}

export function sessionMaxAgeMs(): number {
  const hours = Number(process.env['SESSION_MAX_AGE_HOURS'] ?? 168);
  return (Number.isFinite(hours) && hours > 0 ? hours : 168) * 3_600_000;
}

export async function startSession(
  user: { id: string; role: Role; username?: string },
  request: FastifyRequest | undefined,
  method: Session['method'],
  provider?: string,
): Promise<Session> {
  const now = Date.now();
  const session: Session = {
    id: generateId(),
    userId: user.id,
    role: user.role,
    ...(user.username ? { username: user.username } : {}),
    createdAt: new Date(now).toISOString(),
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: new Date(now + sessionMaxAgeMs()).toISOString(),
    ip: request?.ip ?? 'unknown',
    userAgent: String(request?.headers['user-agent'] ?? 'unknown').slice(0, 300),
    method,
    ...(provider ? { provider } : {}),
  };
  await store.set<Session>(TABLE, session.id, session);
  await store.set<string>(LAST_SIGN_INS, user.id, session.createdAt);
  return session;
}

/** When each account last signed in, by its id. */
export async function lastSignIns(): Promise<Map<string, string>> {
  return new Map(await store.entries<string>(LAST_SIGN_INS));
}

/** Nothing is kept of an account's sessions: it was deleted. */
export async function forgetSessionsOf(userId: string): Promise<void> {
  await revokeUserSessions(userId);
  await store.delete(LAST_SIGN_INS, userId);
}

/** The session if it is valid now. Reads only: "last seen" is when the person last asked for something. */
export async function liveSession(sid: string): Promise<Session | null> {
  const s = await store.get<Session>(TABLE, sid);
  return !s || s.revokedAt || Date.parse(s.expiresAt) <= Date.now() ? null : s;
}

/** The session if it is valid now, for a request made with it; refreshes lastSeenAt at most once a minute. */
export async function activeSession(sid: string): Promise<Session | null> {
  const s = await liveSession(sid);
  if (!s) return null;
  if (Date.now() - Date.parse(s.lastSeenAt) > LAST_SEEN_RESOLUTION_MS) {
    s.lastSeenAt = nowISO();
    await store.set<Session>(TABLE, s.id, s);
  }
  return s;
}

export async function revokeSession(sid: string): Promise<boolean> {
  const s = await store.get<Session>(TABLE, sid);
  if (!s || s.revokedAt) return false;
  s.revokedAt = nowISO();
  await store.set<Session>(TABLE, sid, s);
  return true;
}

/**
 * Revoke every live session a test selects, in one read of the sessions.
 *
 * @returns How many were revoked.
 */
export async function revokeSessions(selects: (session: Session) => boolean): Promise<number> {
  const revoked = (await store.all<Session>(TABLE)).filter((s) => !s.revokedAt && selects(s));
  const at = nowISO();
  await Promise.all(revoked.map((s) => store.set<Session>(TABLE, s.id, { ...s, revokedAt: at })));
  return revoked.length;
}

/** Revoke every live session of a user, optionally keeping one (e.g. the caller's). */
export function revokeUserSessions(userId: string, keep?: string): Promise<number> {
  return revokeSessions((s) => s.userId === userId && s.id !== keep);
}

/** The sessions that are open, of everyone or of one account, the last used first. */
export async function openSessions(userId?: string): Promise<Session[]> {
  const now = Date.now();
  return (await store.all<Session>(TABLE))
    .filter((s) => (userId === undefined || s.userId === userId) && !s.revokedAt && Date.parse(s.expiresAt) > now)
    .sort((a, b) => inTextOrder(b.lastSeenAt, a.lastSeenAt));
}

/** A browser or a device signed in to an account. */
export interface OpenSession {
  id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  ip_address: string;
  user_agent: string;
  method: Session['method'];
  /** The identity provider of an SSO sign-in. */
  provider: string | null;
  /** Whether it is the session this was asked with. */
  current: boolean;
}

/** A session as the API shows it. @param current - The one that asks. */
export function sessionShown(s: Session, current: string | undefined): OpenSession {
  return {
    id: s.id, created_at: s.createdAt, last_seen_at: s.lastSeenAt, expires_at: s.expiresAt,
    ip_address: s.ip, user_agent: s.userAgent, method: s.method, provider: s.provider ?? null, current: s.id === current,
  };
}

/** How long an ended session (revoked or expired) is kept before it is pruned. */
export const ENDED_SESSION_RETENTION_MS = 86_400_000;

/**
 * Delete the sessions that ended (revoked or expired) more than a day ago;
 * returns how many. Run at boot and every hour by the server, so the table
 * holds what is live and what just ended, whoever lists their sessions.
 */
export async function pruneEndedSessions(now = Date.now()): Promise<number> {
  let pruned = 0;
  for (const s of await store.all<Session>(TABLE)) {
    const ended = s.revokedAt ? Date.parse(s.revokedAt) : Date.parse(s.expiresAt);
    if (ended <= now && now - ended > ENDED_SESSION_RETENTION_MS) {
      await store.delete(TABLE, s.id);
      pruned++;
    }
  }
  return pruned;
}

export async function getSession(sid: string): Promise<Session | null> {
  return store.get<Session>(TABLE, sid);
}
