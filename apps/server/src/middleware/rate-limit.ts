/**
 * @module @recurrsive/server/middleware/rate-limit
 *
 * The API's rate limit, in this process's memory (fixed one-minute windows).
 *
 * Who is counted depends on who asks:
 * - a request that is not signed in (a login, the setup, an invite, a made-up
 *   token) is counted by the address it comes from;
 * - a signed-in request (a session or an API key) is counted by its account,
 *   whatever addresses it comes from, with a budget of its own.
 *
 * So the people of one office, who share an address, do not share a budget,
 * and one account cannot multiply its budget by moving between addresses.
 * It runs after the hook that recognises the caller (`optionalAuth`), which
 * costs a signature check and at most one indexed read.
 */

import { plural } from '@recurrsive/core';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { AuthUser } from './auth.js';

/** Rate limiter configuration options. */
export interface RateLimitOptions {
  /** Requests per window for a client that is not signed in, by address (default: 100). */
  max?: number;
  /** Requests per window for a signed-in account (default: six times `max`). */
  userMax?: number;
  /** The window in milliseconds (default: one minute). */
  windowMs?: number;
}

/** Requests counted for one key within its current window. */
interface Counted {
  count: number;
  resetAt: number;
}

/** A person with a few tabs open, each re-reading its page when something changes, stays well under this. */
const USER_MULTIPLE = 6;

let effective: { max: number; userMax: number; windowMs: number } | null = null;

/** The limits this process enforces (null when disabled). */
export function effectiveRateLimit(): { max: number; userMax: number; windowMs: number } | null {
  return effective;
}

/**
 * Register the rate limit. Sets `RateLimit-Limit`, `RateLimit-Remaining` and
 * `RateLimit-Reset` on every counted response and answers 429 with
 * `Retry-After` beyond the limit. Must be registered after `optionalAuth`.
 */
export async function registerRateLimit(app: FastifyInstance, options?: RateLimitOptions): Promise<void> {
  const max = options?.max ?? 100;
  const userMax = options?.userMax ?? max * USER_MULTIPLE;
  const windowMs = options?.windowMs ?? 60_000;
  effective = { max, userMax, windowMs };

  const counts = new Map<string, Counted>();

  // Windows that ended are forgotten every five minutes
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, counted] of counts) {
      if (counted.resetAt <= now) counts.delete(key);
    }
  }, 5 * 60 * 1000);
  cleanup.unref();
  app.addHook('onClose', () => {
    clearInterval(cleanup);
    effective = null;
  });

  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    // Health checks are not counted (a container probes every few seconds). Nothing else is exempt, and never
    // by a header the client chooses: opening the event stream counts as the one request it is.
    if (
      request.url === '/health' ||
      request.url === '/api/v1/health' ||
      request.url === '/api/v1/health/detailed'
    ) {
      return;
    }

    const user = (request as FastifyRequest & { user?: AuthUser }).user;
    // `request.ip` honours X-Forwarded-For only for hops the server is told to trust (TRUST_PROXY), so a client
    // cannot choose its own key by sending the header itself
    const [key, limit] = user ? [`account:${user.id}`, userMax] : [`address:${request.ip}`, max];
    const now = Date.now();

    let counted = counts.get(key);
    if (!counted || counted.resetAt <= now) {
      counted = { count: 0, resetAt: now + windowMs };
      counts.set(key, counted);
    }
    counted.count++;

    const resetSeconds = Math.ceil((counted.resetAt - now) / 1000);
    reply.header('RateLimit-Limit', limit);
    reply.header('RateLimit-Remaining', Math.max(0, limit - counted.count));
    reply.header('RateLimit-Reset', resetSeconds);

    if (counted.count > limit) {
      reply.header('Retry-After', resetSeconds);
      return reply.code(429).send({
        error: 'Too Many Requests',
        message: `Rate limit exceeded. Try again in ${plural(resetSeconds, 'second')}.`,
        retryAfter: resetSeconds,
      });
    }
  });
}
