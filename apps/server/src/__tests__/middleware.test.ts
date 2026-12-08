/**
 * Tests for server middleware: rate limiter, error handler, and validation.
 *
 * Uses Fastify's inject() for zero-network-overhead request simulation.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerRateLimit } from '../middleware/rate-limit.js';
import { registerErrorHandler } from '../middleware/error-handler.js';

// Suppress Fastify logs during tests
// The real module, with the logger silenced (and the clock and IDs fixed where the test pins them)
vi.mock('@recurrsive/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@recurrsive/core')>()),
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

// ---------------------------------------------------------------------------
// Rate Limiter Tests
// ---------------------------------------------------------------------------

describe('registerRateLimit', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    await registerRateLimit(app, { max: 3, windowMs: 10_000 });

    app.get('/test', async () => ({ ok: true }));
    app.get('/health', async () => ({ status: 'ok' }));

    await app.ready();
  });

  afterAll (async () => {
    await app.close();
  });

  it ('allows requests within the limit', async () => {
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['ratelimit-limit']).toBe('3');
    expect(res.headers['ratelimit-remaining']).toBe('2');
  });

  it ('sets rate limit headers on each request', async () => {
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.headers['ratelimit-limit']).toBeDefined();
    expect(res.headers['ratelimit-remaining']).toBeDefined();
    expect(res.headers['ratelimit-reset']).toBeDefined();
  });

  it ('returns 429 after exceeding the limit', async () => {
    // Use up remaining requests
    await app.inject({ method: 'GET', url: '/test' });
    await app.inject({ method: 'GET', url: '/test' });

    // This should be over the limit
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(429);

    const body = JSON.parse(res.body);
    expect(body.error).toBe('Too Many Requests');
    expect(body.retryAfter).toBeGreaterThan(0);
  });

  it ('counts a request whatever headers it carries: "Upgrade: websocket" is no way round the limit', async () => {
    const res = await app.inject({ method: 'GET', url: '/test', headers: { upgrade: 'websocket', connection: 'upgrade' } });
    expect(res.statusCode).toBe(429);
  });

  it ('skips rate limiting for /health endpoint', async () => {
    // Health checks should always succeed regardless of rate limit
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['ratelimit-limit']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Error Handler Tests
// ---------------------------------------------------------------------------

describe('registerErrorHandler', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = Fastify({ logger: false, ajv: { customOptions: { removeAdditional: false } } });
    registerErrorHandler(app);

    app.get('/error/500', async () => {
      throw new Error('Internal failure');
    });

    app.get('/error/400', async (_req, reply) => {
      reply.code(400).send({ error: 'Bad Request', message: 'Invalid param' });
    });

    app.post('/strict', { schema: { body: { type: 'object', additionalProperties: false, properties: { gitUrl: { type: 'string' } } } } }, async () => ({ ok: true }));

    await app.ready();
  });

  afterAll (async () => {
    await app.close();
  });

  it ('returns 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/nonexistent' });
    expect(res.statusCode).toBe(404);

    const body = JSON.parse(res.body);
    expect(body.error).toBe('Not Found');
    expect(body.statusCode).toBe(404);
  });

  it ('returns structured error for 500 errors', async () => {
    const res = await app.inject({ method: 'GET', url: '/error/500' });
    expect(res.statusCode).toBe(500);

    const body = JSON.parse(res.body);
    expect(body.error).toBe('Internal Server Error');
    expect(body.statusCode).toBe(500);
    expect(body.requestId).toBeDefined();
    // Should NOT leak the actual error message
    expect(body.message).toBe('An unexpected error occurred');
  });

  it('names the unknown field a body schema refuses', async () => {
    const res = await app.inject({ method: 'POST', url: '/strict', payload: { gitUrl: 'x', includeReasoning: true } });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toMatchObject({ error: 'Validation Error', message: 'Unknown field "includeReasoning" in the body.' });
  });
});
