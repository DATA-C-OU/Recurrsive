/**
 * @module server/ws/tickets
 *
 * One-time tickets for the event stream. A browser cannot send a header
 * with a WebSocket, and a session token in the socket's address would be
 * written into every proxy's access log and handed to the page's scripts.
 * So a signed-in client asks for a ticket over HTTP (authenticated as any
 * other request) and opens the socket with it: the ticket works once, for
 * half a minute, and is worth nothing afterwards.
 *
 * Tickets live in this process's memory, by their hash. The socket must
 * reach the process that broadcasts the events anyway, and a ticket that
 * a restart forgets is asked for again by the client.
 */

import { createHash, randomBytes } from 'node:crypto';
import { findApiKey } from '../middleware/api-keys.js';
import { liveSession } from '../middleware/sessions.js';
import { accountMayAct, findUserById } from '../middleware/users.js';

/** Who a socket acts for: an account, through the session or the API key that asked for the ticket. */
export interface SocketPrincipal {
  userId: string;
  sessionId?: string;
  apiKeyId?: string;
}

/** How long a ticket can be used, in seconds. */
export const SOCKET_TICKET_TTL_SECONDS = 30;
/** Tickets waiting to be used at once; more than this is not people opening pages. */
const MAX_PENDING = 1000;

const pending = new Map<string, { principal: SocketPrincipal; expiresAt: number }>();
const hashOf = (ticket: string): string => createHash('sha256').update(ticket).digest('hex');

/** A ticket for this principal, or null while too many are waiting to be used. */
export function issueSocketTicket(principal: SocketPrincipal, now = Date.now()): string | null {
  for (const [hash, entry] of pending) {
    if (entry.expiresAt <= now) pending.delete(hash);
  }
  if (pending.size >= MAX_PENDING) return null;
  const ticket = randomBytes(32).toString('base64url');
  pending.set(hashOf(ticket), { principal, expiresAt: now + SOCKET_TICKET_TTL_SECONDS * 1000 });
  return ticket;
}

/** Who the ticket was issued to; null when it is unknown, used already or older than its lifetime. */
export function redeemSocketTicket(ticket: string, now = Date.now()): SocketPrincipal | null {
  const hash = hashOf(ticket);
  const entry = pending.get(hash);
  if (!entry) return null;
  pending.delete(hash); // once, whatever the outcome
  return entry.expiresAt > now ? entry.principal : null;
}

/**
 * Whether the principal may still listen: the account exists and is active,
 * and the session (or the API key) the ticket was asked with is still valid.
 */
export async function principalIsCurrent(principal: SocketPrincipal): Promise<boolean> {
  if (!accountMayAct(await findUserById(principal.userId))) return false;
  if (principal.sessionId && !(await liveSession(principal.sessionId))) return false;
  if (principal.apiKeyId) {
    const key = await findApiKey(principal.apiKeyId);
    if (!key || (key.expiresAt && Date.parse(key.expiresAt) <= Date.now())) return false;
  }
  return true;
}

// recurrsive-ignore architecture.unused-export -- a seam for the tests: what it resets or shows is this module's own state, which nothing else reaches
/** Forget every waiting ticket (tests). */
export function clearSocketTickets(): void {
  pending.clear();
}
