/**
 * @module @recurrsive/server/middleware/rate-limit
 *
 * Lightweight in-memory rate limiter for the Recurrsive API server.
 *
 * Uses a sliding window approach with automatic cleanup.
 * No external dependencies required.
 *
 * @packageDocumentation
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Rate limiter configuration options. */
export interface RateLimitOptions {
  /** Maximum requests per window (default: 100). */
  max?: number;
  /** Time window in milliseconds (default: 60_000 = 1 minute). */
  windowMs?: number;
  /** Custom key extractor (default: IP address). */
  keyGenerator?: (request: FastifyRequest) => string;
  /** Skip rate limiting for certain requests. */
  skip?: (request: FastifyRequest) => boolean;
}

/** Tracks request counts per client within a time window. */
interface ClientRecord {
  /** Number of requests in current window. */
  count: number;
  /** Timestamp when the window resets. */
  resetAt: number;
}

// ---------------------------------------------------------------------------
// Rate Limiter Plugin
// ---------------------------------------------------------------------------

/**
 * Register in-memory rate limiting on a Fastify instance.
 *
 * Sets `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset`
 * response headers. Returns 429 Too Many Requests when exceeded.
 *
 * @param app - The Fastify instance.
 * @param options - Rate limiter configuration.
 */
let effective: { max: number; windowMs: number } | null = null;

/** The limit actually enforced by this process (null when disabled). */
export function effectiveRateLimit(): { max: number; windowMs: number } | null {
  return effective;
}

export async function registerRateLimit(
  app: FastifyInstance,
  options?: RateLimitOptions,
): Promise<void> {
  const max = options?.max ?? 100;
  const windowMs = options?.windowMs ?? 60_000;
  effective = { max, windowMs };
  const keyGenerator = options?.keyGenerator ?? defaultKeyGenerator;
  const skip = options?.skip;

  const store = new Map<string, ClientRecord>();

  // Periodic cleanup of expired entries (every 5 minutes)
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of store) {
      if (record.resetAt <= now) {
        store.delete(key);
      }
    }
  }, 5 * 60 * 1000);

  // Clean up on server close
  app.addHook('onClose', () => {
    clearInterval(cleanupInterval);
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

    // Custom skip logic
    if (skip?.(request)) {
      return;
    }

    const key = keyGenerator(request);
    const now = Date.now();

    let record = store.get(key);

    if (!record || record.resetAt <= now) {
      // New window
      record = { count: 0, resetAt: now + windowMs };
      store.set(key, record);
    }

    record.count++;

    // Set rate limit headers
    const remaining = Math.max(0, max - record.count);
    const resetSeconds = Math.ceil((record.resetAt - now) / 1000);

    reply.header('RateLimit-Limit', max);
    reply.header('RateLimit-Remaining', remaining);
    reply.header('RateLimit-Reset', resetSeconds);

    if (record.count > max) {
      reply.header('Retry-After', resetSeconds);
      return reply.code(429).send({
        error: 'Too Many Requests',
        message: `Rate limit exceeded. Try again in ${resetSeconds} seconds.`,
        retryAfter: resetSeconds,
      });
    }
  });
}

/**
 * Default key generator — the client IP as Fastify resolved it.
 *
 * `request.ip` honours X-Forwarded-For only for hops the server is configured
 * to trust (`TRUST_PROXY`), so clients cannot choose their own key by sending
 * the header themselves.
 */
function defaultKeyGenerator(request: FastifyRequest): string {
  return request.ip;
}
