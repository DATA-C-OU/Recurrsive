/**
 * Hardening found by the server review of 2026-12-06, on the real server and
 * store: a disabled account stays disabled through SSO; /health says nothing
 * about projects, is not audited and fails with the store; webhook secrets
 * are stored encrypted and still sign deliveries.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the webhook receiver listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { findOrCreateSSOUser, updateUser } from '../middleware/users.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
const admin = { authorization: `Bearer ${(await signIn('admin', 'hard-admin')).token}` };

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(() => app.close());

describe('SSO', () => {
  it('a user disabled here stays disabled whatever the identity provider says', async () => {
    const first = await findOrCreateSSOUser('okta', 'leaver@example.com', 'Lea', 'Ver', 'analyst', true);
    expect(first).toMatchObject({ status: 'active' });
    await updateUser(first!.id, { status: 'disabled' });
    const again = await findOrCreateSSOUser('okta', 'leaver@example.com', 'Lea', 'Ver', 'admin', true);
    expect(again).toMatchObject({ id: first!.id, status: 'disabled', role: 'analyst' });
  });
});

describe('/health', () => {
  it('says nothing about projects and is not audited', async () => {
    const audited = async () => (await store.all('audit_events')).length + (await store.all('audit_reads')).length;
    const before = await audited();
    const res = await app.inject({ method: 'GET', url: '/health?project=does-not-exist' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
    expect(res.body).not.toMatch(/does-not-exist|No project/);
    expect(await audited()).toBe(before);
    // ...while any other read is
    await app.inject({ method: 'GET', url: '/api/v1/no-such-endpoint' });
    expect(await audited()).toBe(before + 1);
  });
});

describe('webhook secrets', () => {
  let receiver: Server;
  let url = '';
  const seen: Array<{ signature: string | undefined; body: string }> = [];
  beforeAll(async () => {
    receiver = createHttpServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        seen.push({ signature: req.headers[`x-${PRODUCT.id}-signature`] as string | undefined, body });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  });
  afterAll(() => new Promise<void>((r) => receiver.close(() => r())));

  it('are stored encrypted, never returned, and still sign deliveries', async () => {
    const secret = 'webhook-signing-secret-0123456789';
    const created = await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: admin, payload: { url, events: ['analysis.complete'], secret } });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().data.id as string;
    expect(created.body).not.toContain(secret);
    expect(JSON.stringify(await store.all('webhooks'))).not.toContain(secret);

    const test = await app.inject({ method: 'POST', url: `/api/v1/webhooks/${id}/test`, headers: admin });
    expect(test.statusCode, test.body).toBe(200);
    const delivery = seen.at(-1)!;
    expect(delivery.signature).toBe(`sha256=${createHmac('sha256', secret).update(delivery.body).digest('hex')}`);
  });
});
