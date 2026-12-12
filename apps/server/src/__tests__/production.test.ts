/**
 * Production metrics as runtime evidence, on the real server and engine: an
 * admin connects a project to its metrics endpoint (a real HTTP server that
 * checks the bearer token), the analysis reads it and quantifies what the
 * measured AI spend bounds, a failed read never fails the analysis, the
 * token never leaves the server, and deleting the project deletes it all.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git and metrics servers listen on 127.0.0.1
});

import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';

const TOKEN = 'ops-token-for-the-test-0123456789abcdef';
const METRICS = `# TYPE app_jobs gauge
app_jobs{label="dead"} 44
app_ai_cost_usd_24h{label="all"} 12.345
app_alert{label="jobs_dead"} 1
app_alert{label="backup_old"} 0
`;

let app: FastifyInstance;
let git: GitServer;
let metrics: Server;
let metricsUrl = '';
let metricsUp = true;
let lastAuth: string | undefined;
const admin = { authorization: `Bearer ${(await signIn('admin', 'prod-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'prod-analyst')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'prod-viewer')).token}` };

async function idle(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (!projects.runningAnalysis() && projects.queued() === 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('analyses did not finish');
}

beforeAll(async () => {
  metrics = createHttpServer((req, res) => {
    lastAuth = req.headers.authorization;
    if (!metricsUp) return res.writeHead(503).end();
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end('unauthorized');
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' }).end(METRICS);
  });
  await new Promise<void>((r) => metrics.listen(0, '127.0.0.1', r));
  metricsUrl = `http://127.0.0.1:${(metrics.address() as AddressInfo).port}/metrics`;
  git = await startGitServer({
    'src/llm.ts': [
      "import OpenAI from 'openai';",
      'const openai = new OpenAI({ timeout: 10_000 });',
      'export async function summarize(text: string) {',
      "  const res = await openai.chat.completions.create({ model: 'gpt-4.1-mini', messages: [{ role: 'user', content: text }] });",
      "  return res.choices[0]?.message.content ?? '';",
      '}',
      '',
    ].join('\n'),
    'package.json': JSON.stringify({ name: 'ai-app', private: true, dependencies: { openai: '^4.0.0' } }),
  });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await git.close();
  metrics.closeAllConnections();
  await new Promise<void>((r) => metrics.close(() => r()));
});

describe('production metrics', () => {
  let projectId = '';

  it('a project starts without a source; only admins set one', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'AI app', repository: git.url } });
    expect(created.statusCode, created.body).toBe(201);
    projectId = created.json().data.id;

    const read = await app.inject({ method: 'GET', url: `/api/v1/production?project=${projectId}`, headers: viewer });
    expect(read.json().data).toEqual({ project: { id: projectId, name: 'AI app' }, source: null, signals: null });
    for (const headers of [viewer, analyst]) {
      expect((await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers, payload: { url: metricsUrl } })).statusCode).toBe(403);
    }
    expect((await app.inject({ method: 'POST', url: `/api/v1/production/read?project=${projectId}`, headers: analyst })).json().code).toBe('NO_PRODUCTION_SOURCE');
    expect((await app.inject({ method: 'GET', url: '/api/v1/production?project=nope', headers: viewer })).statusCode).toBe(404);
  });

  it('refuses URLs it must not read', async () => {
    for (const url of ['ftp://example.com/metrics', 'not a url at all', `http://user:pw@127.0.0.1:1/metrics`]) {
      const res = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url } });
      expect(res.statusCode, url).toBe(400);
    }
    const spaced = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl, token: 'two words' } });
    expect(spaced.statusCode).toBe(400);
  });

  it('saving reads at once and says why a read failed; the token is never returned', async () => {
    const without = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl } });
    expect(without.statusCode).toBe(200);
    expect(without.json().data.signals).toMatchObject({ ok: false, http_status: 401, error: expect.stringMatching(/it needs a token/) });

    const saved = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl, token: TOKEN } });
    expect(saved.json().data.source).toMatchObject({ url: metricsUrl, has_token: true, created_by: 'prod-admin' });
    expect(saved.json().data.signals).toMatchObject({
      ok: true, series_count: 4, ai_spend: { usd: 12.35 },
      alerts: [{ name: 'jobs_dead', firing: true }, { name: 'backup_old', firing: false }],
    });
    expect(lastAuth).toBe(`Bearer ${TOKEN}`);

    const page = await app.inject({ method: 'GET', url: `/api/v1/production?project=${projectId}`, headers: viewer });
    expect(page.body).not.toContain(TOKEN);
    const stored = JSON.stringify(await store.all('production_sources'));
    expect(stored).not.toContain(TOKEN); // encrypted at rest
  });

  it('the analysis reads production, quantifies what the measured AI spend bounds and records the read', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json().project.id).toBe(projectId);
    await idle();

    const list = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: viewer })).json().data as Array<{ tags: string[]; expected_impact: { quantification: Record<string, unknown> } }>;
    const uncapped = list.find((o) => o.tags.includes('ai.llm-call-without-output-cap'));
    expect(uncapped?.expected_impact.quantification).toMatchObject({ status: 'quantified', unit: 'USD', low: 0, high: 12.35, period: 'day' });
    expect(list.filter((o) => o !== uncapped).every((o) => o.expected_impact.quantification['status'] === 'not_quantified')).toBe(true);

    const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: viewer })).json().data;
    expect(history[0].production).toMatchObject({ ok: true, series_count: 4, alerts_firing: ['jobs_dead'], ai_spend_usd_24h: 12.35 });
  });

  it('a failed read leaves the impact unquantified and the analysis complete', async () => {
    metricsUp = false;
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode).toBe(202);
    await idle();
    const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: viewer })).json().data;
    expect(history[0]).toMatchObject({ status: 'success', production: { ok: false, error: 'The endpoint answered HTTP 503.' } });
    const list = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: viewer })).json().data as Array<{ tags: string[]; expected_impact: { quantification: Record<string, unknown> } }>;
    expect(list.find((o) => o.tags.includes('ai.llm-call-without-output-cap'))?.expected_impact.quantification['status']).toBe('not_quantified');

    metricsUp = true;
    const now = await app.inject({ method: 'POST', url: `/api/v1/production/read?project=${projectId}`, headers: analyst });
    expect(now.json().data).toMatchObject({ ok: true, series_count: 4 });
  });

  it('a URL on another origin drops the saved token; null removes it', async () => {
    const moved = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl.replace('127.0.0.1', 'localhost') } });
    expect(moved.json().data.source.has_token).toBe(false);
    expect(lastAuth).toBeUndefined();
    const back = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl, token: TOKEN } });
    expect(back.json().data.source.has_token).toBe(true);
    const same = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: `${metricsUrl}?v=1` } });
    expect(same.json().data.source.has_token).toBe(true); // same origin keeps it
    const cleared = await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl, token: null } });
    expect(cleared.json().data.source.has_token).toBe(false);
  });

  it('removing the source, then the project, deletes what was recorded', async () => {
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/production/source?project=${projectId}`, headers: analyst })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/production/source?project=${projectId}`, headers: admin })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/v1/production?project=${projectId}`, headers: viewer })).json().data).toMatchObject({ source: null, signals: null });
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/production/source?project=${projectId}`, headers: admin })).statusCode).toBe(404);

    await app.inject({ method: 'PUT', url: `/api/v1/production/source?project=${projectId}`, headers: admin, payload: { url: metricsUrl, token: TOKEN } });
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${projectId}`, headers: admin })).statusCode).toBe(204);
    expect(await store.get('production_sources', projectId)).toBeNull();
    expect(await store.get('production_signals', projectId)).toBeNull();
  });
});
