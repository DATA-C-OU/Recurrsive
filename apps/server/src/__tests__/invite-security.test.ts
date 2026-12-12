/**
 * An invite link's token is a credential (whoever holds it joins with the
 * invited role). It must not be readable anywhere but in the answer to
 * creating the invite: not in the invite list, the store, or the audit trail
 * as it is kept and as an admin reads it. Real server, real store.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { store } from '../store.js';
import { redactRequestUrl } from '../middleware/audit.js';
import { signIn } from './helpers/sign-in.js';

let app: FastifyInstance;
const admin = { authorization: `Bearer ${(await signIn('admin', 'inv-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'inv-viewer')).token}` };

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(() => app.close());

describe('invite tokens', () => {
  it('are shown once, kept only as a hash, and never reach the audit trail, kept or read', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/invites', headers: admin, payload: { email: 'new.admin@example.com', role: 'admin' } });
    expect(created.statusCode, created.body).toBe(201);
    const token = created.json().data.token as string;
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    // someone opens the link (anonymous), as the dashboard's invite page does
    expect((await app.inject({ method: 'GET', url: `/api/v1/invites/${token}/validate` })).json().data).toMatchObject({ email: 'new.admin@example.com', role: 'admin' });

    const list = (await app.inject({ method: 'GET', url: '/api/v1/invites', headers: admin })).body;
    expect(list).not.toContain(token);
    expect(list).not.toContain('tokenHash');
    expect(JSON.stringify(await store.all('invites'))).not.toContain(token);
    const audited = JSON.stringify([...(await store.all('audit_events')), ...(await store.all('audit_reads'))]);
    expect(audited).not.toContain(token);
    expect(audited).toContain('/api/v1/invites/[REDACTED]/validate');

    // The audit trail as it is read: an admin sees the request without the token, a viewer does not read it at all
    expect((await app.inject({ method: 'GET', url: '/api/v1/audit', headers: viewer })).statusCode).toBe(403);
    const trail = (await app.inject({ method: 'GET', url: '/api/v1/audit?limit=1000', headers: admin })).body;
    expect(trail).not.toContain(token);
    expect(trail).toContain('/api/v1/invites/[REDACTED]/validate');

    // the link still works for the person it was sent to
    const accepted = await app.inject({ method: 'POST', url: `/api/v1/invites/${token}/accept`, payload: { username: 'newadmin', password: 'A-long-enough-passw0rd!' } });
    expect(accepted.statusCode, accepted.body).toBe(201);
    expect((await app.inject({ method: 'GET', url: `/api/v1/invites/${token}/validate` })).statusCode).toBe(400);
  });

  it('a wrong token opens nothing', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/v1/invites/${'0'.repeat(64)}/validate` })).statusCode).toBe(404);
  });
});

describe('redactRequestUrl', () => {
  it('takes credentials out of query strings, secret route parameters and invite links before routing', () => {
    expect(redactRequestUrl('/ws?token=abc.def.ghi&x=1')).toBe('/ws?token=%5BREDACTED%5D&x=1');
    expect(redactRequestUrl('/api/v1/invites/deadbeefdeadbeef/accept', { token: 'deadbeefdeadbeef' })).toBe('/api/v1/invites/[REDACTED]/accept');
    expect(redactRequestUrl('/api/v1/invites/deadbeefdeadbeef/validate')).toBe('/api/v1/invites/[REDACTED]/validate');
    expect(redactRequestUrl('/api/v1/projects/abc')).toBe('/api/v1/projects/abc');
  });
});
