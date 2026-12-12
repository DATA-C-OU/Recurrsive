/**
 * Deny-by-default authorization, verified against every registered route.
 *
 * The server is built with all tiers enabled; each route is called without
 * credentials and with each role, and must answer 401/403 before any handler
 * runs. A new route therefore cannot ship unprotected unless it is added to
 * PUBLIC_ROUTES on purpose.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { resolveAccess, routeAccess, PUBLIC_ROUTES } from '../middleware/access.js';
import { getAuditEvents } from '../middleware/audit.js';
import type { Access } from '../middleware/access.js';
import { signIn } from './helpers/sign-in.js';

let app: FastifyInstance;
const savedEnv = { ...process.env };

const tokens = {
  viewer: (await signIn('viewer', 't-viewer')).token,
  analyst: (await signIn('analyst', 't-analyst')).token,
  admin: (await signIn('admin', 't-admin')).token,
};

function concrete(path: string): string {
  return path.replace(/:[A-Za-z_]+/g, 'x').replace(/\*/g, 'x');
}

function routes(): Array<{ method: string; path: string; access: Access }> {
  return [...routeAccess.entries()]
    .map(([key, access]) => {
      const [method, path] = key.split(' ') as [string, string];
      return { method, path, access };
    })
    .filter((r) => r.method !== 'HEAD' && r.method !== 'OPTIONS');
}

async function call(method: string, path: string, token?: string) {
  return app.inject({
    method: method as 'GET',
    url: concrete(path),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    // Deliberately invalid body: the access check must answer before validation.
    payload: method === 'GET' || method === 'DELETE' ? undefined : { __probe: true },
  });
}

beforeAll(async () => {
  delete process.env['DATABASE_URL'];
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  process.env = savedEnv;
});

describe('access policy', () => {
  it('records a change only an admin may make as administration in the audit trail, and reading as a read', async () => {
    const admin = { authorization: `Bearer ${tokens.admin}` };
    await app.inject({ method: 'POST', url: '/api/v1/invites', headers: admin, payload: { role: 'viewer' } });
    await app.inject({ method: 'GET', url: '/api/v1/users', headers: admin });
    await app.inject({ method: 'POST', url: '/api/v1/auth/ws-ticket', headers: admin });
    const events = (await getAuditEvents({ limit: 200 })).events;
    expect(events.find((e) => e.method === 'POST' && e.url === '/api/v1/invites')?.action).toBe('admin');
    expect(events.find((e) => e.method === 'GET' && e.url === '/api/v1/users')?.action).toBe('read');
    expect((await getAuditEvents({ action: 'admin', limit: 200 })).events.every((e) => routeAccess.has(`${e.method} ${e.url}`) ? routeAccess.get(`${e.method} ${e.url}`) === 'admin' : true)).toBe(true);
  });

  it('resolves defaults by method and prefix', () => {
    expect(resolveAccess('GET', '/health')).toBe('public');
    expect(resolveAccess('GET', '/api/v1/findings')).toBe('viewer');
    expect(resolveAccess('POST', '/api/v1/analyze')).toBe('analyst');
    expect(resolveAccess('GET', '/api/v1/users')).toBe('admin');
    expect(resolveAccess('GET', '/api/v1/sso/providers')).toBe('admin');
    expect(resolveAccess('PATCH', '/api/v1/config')).toBe('admin');
    expect(resolveAccess('GET', '/api/v1/config')).toBe('viewer');
    expect(resolveAccess('PUT', '/api/v1/auth/change-password')).toBe('viewer');
    expect(resolveAccess('GET', '/api/v1/configuration')).toBe('viewer'); // prefix match is per path segment
  });

  it('registers a substantial route table', () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(120);
  });

  it('exposes exactly the allow-listed public routes', () => {
    const allowed = new Set(PUBLIC_ROUTES.map(([m, p]) => `${m} ${p}`));
    const publicRoutes = routes().filter((r) => r.access === 'public').map((r) => `${r.method} ${r.path}`);
    for (const r of publicRoutes) expect(allowed, `unexpected public route ${r}`).toContain(r);
  });

  it('rejects unauthenticated calls to every non-public route with 401', async () => {
    const failures: string[] = [];
    for (const r of routes().filter((x) => x.access !== 'public')) {
      const res = await call(r.method, r.path);
      if (res.statusCode !== 401) failures.push(`${r.method} ${r.path} -> ${res.statusCode}`);
    }
    expect(failures).toEqual([]);
  });

  it('rejects an invalid bearer token with 401', async () => {
    const res = await call('GET', '/api/v1/findings', 'not-a-jwt');
    expect(res.statusCode).toBe(401);
  });

  it('enforces the minimum role on every route', async () => {
    const failures: string[] = [];
    for (const r of routes()) {
      if (r.access === 'admin') {
        for (const role of ['viewer', 'analyst'] as const) {
          const res = await call(r.method, r.path, tokens[role]);
          if (res.statusCode !== 403) failures.push(`${role} ${r.method} ${r.path} -> ${res.statusCode}`);
        }
      } else if (r.access === 'analyst') {
        const res = await call(r.method, r.path, tokens.viewer);
        if (res.statusCode !== 403) failures.push(`viewer ${r.method} ${r.path} -> ${res.statusCode}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('closes the specific holes found in the 2026-11-27 audit', async () => {
    for (const path of ['/api/v1/export/graph', '/api/v1/export/history']) {
      const route = routes().find((r) => r.method === 'GET' && r.path.startsWith(path));
      if (route) expect((await call('GET', route.path)).statusCode).toBe(401);
    }
    expect((await call('PUT', '/api/v1/sso/providers/okta', tokens.viewer)).statusCode).toBe(403);
    expect((await call('PATCH', '/api/v1/config', tokens.viewer)).statusCode).toBe(403);
    expect((await call('PUT', '/api/v1/git-credentials/github.com', tokens.analyst)).statusCode).toBe(403);
    expect((await call('POST', '/api/v1/push-hook/secret', tokens.analyst)).statusCode).toBe(403);
  });

  it('lets every signed-in person manage their own API keys (personal, like access tokens)', () => {
    for (const [method, path] of [['POST', '/api/v1/api-keys'], ['GET', '/api/v1/api-keys'], ['DELETE', '/api/v1/api-keys/:id']] as const) {
      expect(routes().find((r) => r.method === method && r.path === path)?.access, `${method} ${path}`).toBe('viewer');
    }
  });
});
