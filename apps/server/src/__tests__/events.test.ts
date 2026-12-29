/**
 * Outbound events on the real server and engine: a registered webhook
 * receives analysis, new-opportunity and decision events, retries a failed
 * delivery with the same delivery ID, and every attempt is logged. Only the
 * network boundary (safeFetch) is replaced.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const net = vi.hoisted(() => ({
  calls: [] as Array<{ url: string; headers: Record<string, string>; body: { event: string; data: Record<string, unknown> } }>,
  failNext: 0,
}));

vi.mock('../security/outbound.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../security/outbound.js')>();
  return {
    ...actual,
    assertPublicUrl: async (raw: string) => new URL(raw),
    safeFetch: async (url: string, init: RequestInit = {}) => {
      net.calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      if (net.failNext > 0) {
        net.failNext--;
        return new Response('busy', { status: 503, headers: { 'retry-after': '0' } });
      }
      return new Response('ok', { status: 200 });
    },
  };
});

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { flushEventDispatch } from '../deliveries/dispatch.js';
import { deliverWithRetry } from '../deliveries/webhooks.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'events-admin')).token}` };

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir } });
  expect(res.statusCode, res.body).toBe(202);
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'events-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('outbound events', () => {
  it('delivers analysis, new-opportunity and decision events to a subscribed webhook', async () => {
    const reg = await app.inject({
      method: 'POST', url: '/api/v1/webhooks', headers: auth,
      payload: { url: `https://hooks.example.com/${PRODUCT.id}`, events: ['analysis.complete', 'opportunity.created', 'opportunity.updated'], secret: 's3cret-signing-key' },
    });
    expect(reg.statusCode, reg.body).toBe(201);
    const hookId = reg.json().data.id as string;

    await analyze();
    await flushEventDispatch();

    const events = net.calls.map((c) => c.body.event);
    expect(events).toContain('analysis.complete');
    expect(events).toContain('opportunity.created');
    const created = net.calls.find((c) => c.body.event === 'opportunity.created')!;
    expect(created.body.data['count']).toBeGreaterThan(0);
    expect(created.headers[`${PRODUCT.header}Signature`]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(created.headers[`${PRODUCT.header}Event`]).toBe('opportunity.created');

    // a decision fires opportunity.updated
    const list = (await app.inject({ method: 'GET', url: '/api/v1/opportunities?limit=5', headers: auth })).json();
    const first = (Array.isArray(list.data) ? list.data : list.data.opportunities)[0] as { id: string };
    const patch = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${first.id}`, headers: auth, payload: { status: 'accepted', reason: 'next sprint' } });
    expect(patch.statusCode, patch.body).toBe(200);
    await flushEventDispatch();
    const updated = net.calls.filter((c) => c.body.event === 'opportunity.updated').at(-1)!;
    expect(updated.body.data).toMatchObject({ id: first.id, from: 'proposed', to: 'accepted', reason: 'next sprint' });

    // a re-run with nothing new sends no opportunity.created
    const before = net.calls.filter((c) => c.body.event === 'opportunity.created').length;
    await analyze();
    await flushEventDispatch();
    expect(net.calls.filter((c) => c.body.event === 'opportunity.created').length).toBe(before);

    const deliveries = (await app.inject({ method: 'GET', url: `/api/v1/webhooks/${hookId}/deliveries`, headers: auth })).json();
    const log = (deliveries.data ?? deliveries) as Array<{ status: string }>;
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log.every((d) => d.status === 'success')).toBe(true);
  });

  it('shows registrations to admins only, and never the secret or its ciphertext', async () => {
    // What was registered above answered without the secret
    const list = await app.inject({ method: 'GET', url: '/api/v1/webhooks', headers: auth });
    expect(list.statusCode, list.body).toBe(200);
    const hook = (list.json().data as Array<Record<string, unknown>>)[0]!;
    expect(hook).toMatchObject({ address: `https://hooks.example.com/${PRODUCT.id}`, signed: true, active: true });
    expect(Object.keys(hook).sort()).toEqual(['active', 'address', 'created_at', 'delivery_count', 'events', 'failure_count', 'format', 'id', 'last_delivery', 'min_severity', 'projects', 'sends', 'signed']);
    expect(list.body).not.toContain('s3cret-signing-key');
    expect(list.body).not.toMatch(/secret/i);

    // A webhook's address often carries a token: neither it nor the delivery log is a viewer's or an analyst's to read
    for (const role of ['viewer', 'analyst'] as const) {
      const other = { authorization: `Bearer ${(await signIn(role, `events-${role}`)).token}` };
      for (const url of ['/api/v1/webhooks', `/api/v1/webhooks/${hook['id'] as string}/deliveries`, '/api/v1/webhooks/events']) {
        expect((await app.inject({ method: 'GET', url, headers: other })).statusCode, `${role} ${url}`).toBe(403);
      }
    }

    const unsigned = await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: auth, payload: { url: 'https://hooks.example.com/unsigned', events: ['analysis.failed'] } });
    expect(unsigned.statusCode, unsigned.body).toBe(201);
    expect(unsigned.json().data).toMatchObject({ signed: false });
    expect(unsigned.json().data).not.toHaveProperty('secret');
    const patched = await app.inject({ method: 'PATCH', url: `/api/v1/webhooks/${hook['id'] as string}`, headers: auth, payload: { active: true } });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.body).not.toMatch(/secret/i);
  });

  it('deleting a webhook removes its delivery log with it', async () => {
    const { store } = await import('../store.js');
    const hooks = (await app.inject({ method: 'GET', url: '/api/v1/webhooks', headers: auth })).json().data as Array<{ id: string; signed: boolean }>;
    const signed = hooks.find((h) => h.signed)!;
    const logged = async () => (await store.all<{ webhook_id: string }>('webhook_deliveries')).filter((d) => d.webhook_id === signed.id).length;
    expect(await logged()).toBeGreaterThanOrEqual(3);
    for (const h of hooks) {
      expect((await app.inject({ method: 'DELETE', url: `/api/v1/webhooks/${h.id}`, headers: auth })).statusCode).toBe(200);
    }
    expect(await logged()).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/api/v1/webhooks/${signed.id}/deliveries`, headers: auth })).statusCode).toBe(404);
  });

  it('retries retryable failures with the same delivery ID and stops on success', async () => {
    net.calls.length = 0;
    net.failNext = 2;
    const sleeps: number[] = [];
    const result = await deliverWithRetry('https://hooks.example.com/x', undefined,
      { event: 'analysis.complete', body: '{}' },
      { maxRetries: 3, sleep: async (ms) => void sleeps.push(ms) });
    expect(result).toMatchObject({ success: true, attempts: 3 });
    expect(sleeps).toEqual([1000, 4000]);
    const ids = new Set(net.calls.map((c) => c.headers[`${PRODUCT.header}Delivery`]));
    expect(ids.size).toBe(1);
  });

  it('gives up after the retry budget', async () => {
    net.calls.length = 0;
    net.failNext = 10;
    const result = await deliverWithRetry('https://hooks.example.com/x', undefined,
      { event: 'analysis.failed', body: '{}' },
      { maxRetries: 2, sleep: async () => {} });
    expect(result).toMatchObject({ success: false, attempts: 3, status_code: 503 });
    net.failNext = 0;
  });
});

describe('request handling', () => {
  it('treats an empty JSON body as no body, but still rejects malformed and prototype-polluting JSON', async () => {
    // Signing out ends the session it is sent with: a session of its own, not the one the other requests use
    const own = (await signIn('admin', 'events-admin')).headers;
    const empty = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { ...own, 'content-type': 'application/json' }, payload: '' });
    expect(empty.statusCode).not.toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: own })).statusCode).toBe(401);
    const bad = await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: { ...auth, 'content-type': 'application/json' }, payload: '{"url":' });
    expect(bad.statusCode).toBe(400);
    const poisoned = await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: { ...auth, 'content-type': 'application/json' }, payload: '{"__proto__":{"admin":true},"url":"https://x.example.com","events":["analysis.complete"]}' });
    expect(poisoned.statusCode).toBe(400);
  });
});
