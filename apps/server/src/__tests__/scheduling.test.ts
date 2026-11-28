/**
 * Scheduled reports on the real server and engine: cron validation, stored
 * and downloadable files, the analyzer filter, the scheduler tick, the
 * report.generated event, and the recorded health score. Only the network
 * boundary is replaced.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const net = vi.hoisted(() => ({ events: [] as string[] }));
vi.mock('../security/outbound.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../security/outbound.js')>()),
  assertPublicUrl: async (raw: string) => new URL(raw),
  safeFetch: async (_url: string, init: RequestInit = {}) => {
    net.events.push(JSON.parse(String(init.body)).event);
    return new Response('ok', { status: 200 });
  },
}));

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { createToken } from '../middleware/auth.js';
import { runDueSchedules } from '../routes/scheduling.js';
import { store } from '../store.js';

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${createToken('sched-admin', 'admin')}` };

async function analyze(): Promise<void> {
  expect((await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir } })).statusCode).toBe(202);
  for (let i = 0; i < 100; i++) {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete') return;
    if (s.phase === 'error') throw new Error(s.error);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('analysis did not finish');
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-sched-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env['RECURRSIVE_ALLOWED_PATHS'] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('scheduled reports', () => {
  it('rejects invalid or impossible cron expressions and unsupported options', async () => {
    for (const payload of [
      { name: 'x', schedule: '0 9 * *' },
      { name: 'x', schedule: '61 9 * * *' },
      { name: 'x', schedule: '0 0 31 2 *' },
      { name: 'x', schedule: '0 9 * * *', formats: ['pdf'] },
      { name: 'x', schedule: '0 9 * * *', recipients: ['a@b.c'] },
      { name: 'x', schedule: '0 9 * * *', timezone: 'Europe/Paris' },
    ]) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('fails a run honestly before any analysis', async () => {
    const created = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'early', schedule: '0 9 * * 1' } })).json().data;
    const run = (await app.inject({ method: 'POST', url: `/api/v1/schedules/${created.id}/run`, headers: auth })).json().data;
    expect(run).toMatchObject({ status: 'failed', files: [] });
    expect(run.error).toMatch(/No analysis yet/);
  });

  it('generates every requested format, filtered by analyzer, and serves the files', async () => {
    await analyze();
    const health = await app.inject({ method: 'GET', url: '/api/v1/health-score', headers: auth });
    expect(health.statusCode).toBe(200);
    expect(health.json().data).not.toHaveProperty('tech_debt');

    await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: auth, payload: { url: 'https://hooks.example.com/r', events: ['report.generated'] } });
    const created = await app.inject({
      method: 'POST', url: '/api/v1/schedules', headers: auth,
      payload: { name: 'Weekly security', schedule: '0 9 * * 1', formats: ['json', 'sarif'], analyzers: ['security'] },
    });
    expect(created.statusCode, created.body).toBe(201);
    const schedule = created.json().data;
    expect(schedule.nextRunAt).toMatch(/T09:00:00\.000Z$/);
    expect(new Date(schedule.nextRunAt).getUTCDay()).toBe(1);

    const run = (await app.inject({ method: 'POST', url: `/api/v1/schedules/${schedule.id}/run`, headers: auth })).json().data;
    expect(run.status, run.error).toBe('completed');
    expect(run.files.map((f: { format: string }) => f.format)).toEqual(['json', 'sarif']);
    expect(run.opportunityCount).toBeGreaterThan(0);

    const sarif = await app.inject({ method: 'GET', url: run.files[1].downloadUrl, headers: auth });
    expect(sarif.statusCode).toBe(200);
    expect(sarif.headers['content-type']).toContain('application/sarif+json');
    const ruleIds = JSON.parse(sarif.body).runs[0].results.map((r: { ruleId: string }) => r.ruleId);
    expect(ruleIds.length).toBeGreaterThan(0);
    expect(ruleIds.every((id: string) => id.startsWith('security.'))).toBe(true);

    expect((await app.inject({ method: 'GET', url: `/api/v1/schedules/runs/${run.id}/html`, headers: auth })).statusCode).toBe(404);
    await new Promise((r) => setTimeout(r, 50));
    expect(net.events).toContain('report.generated');
  });

  it('runs due schedules once and advances them', async () => {
    const created = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'hourly', schedule: '0 * * * *', formats: ['markdown'] } })).json().data;
    const due = { ...(await store.get<Record<string, unknown>>('schedules', created.id))!, nextRunAt: new Date(Date.now() - 60_000).toISOString() };
    await store.set('schedules', created.id, due);

    const started = await runDueSchedules();
    expect(started).toBeGreaterThanOrEqual(1);
    const after = (await app.inject({ method: 'GET', url: `/api/v1/schedules/${created.id}`, headers: auth })).json().data;
    expect(after.totalRuns).toBe(1);
    expect(Date.parse(after.nextRunAt)).toBeGreaterThan(Date.now());
    expect(await runDueSchedules()).toBe(0);
  });
});
