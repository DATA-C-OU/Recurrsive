/**
 * Server-backed commands against a loopback fake API serving the response
 * shapes of the real server (captured from a running instance). Each test
 * checks the request (method, path, body) and what the user sees.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakeApi, type FakeApi } from '../helpers/fake-api.js';
import { runCli } from '../helpers/run-cli.js';

const ENV_KEYS = ['RECURRSIVE_API_URL', 'RECURRSIVE_SERVER', 'RECURRSIVE_API_KEY', 'RECURRSIVE_TOKEN', 'RECURRSIVE_API_TOKEN', 'RECURRSIVE_CONFIG_DIR'];
let saved: Record<string, string | undefined>;
let api: FakeApi;
let home: string;

const run = (...args: string[]) => runCli(home, ...args);
const last = () => api.requests[api.requests.length - 1]!;

beforeAll(async () => {
  api = await startFakeApi();
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  home = await mkdtemp(join(tmpdir(), 'recurrsive-home-'));
  process.env['RECURRSIVE_CONFIG_DIR'] = join(home, '.recurrsive');
  process.env['RECURRSIVE_API_URL'] = api.url;
  process.env['RECURRSIVE_API_KEY'] = 'rk_test';
  api.requests.length = 0;
  api.routes.clear();
});

afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  await rm(home, { recursive: true, force: true });
});

// ── Fixtures (shapes from the live server) ─────────────────────────────────

const project = {
  id: '6693f355-3e98-4c5d-a5c7-ca22e608917e', name: 'sample', slug: 'sample', description: '',
  repository: 'https://example.com/r.git', language: 'TypeScript', framework: 'fastify',
  healthScore: 66, lastAnalysis: '2026-11-27T20:32:31.864Z', createdAt: '2026-11-27T20:32:26.494Z', updatedAt: '2026-11-27T20:32:31.864Z',
  settings: { analyzers: ['security'], collectors: ['git'], autoAnalyze: false, notifyOnCritical: true },
};
const neverAnalysed = { ...project, id: 'b1', name: 'fresh', healthScore: 0, lastAnalysis: null };
const secret = {
  id: 'ae052eaa-f5a7-4b85-9549-3ce10b6d4468', key: 'DB_PASSWORD', description: '', backend: 'local', version: 1, tags: [],
  createdBy: 'api-user', lastRotated: null, rotationIntervalDays: 0, expiresAt: null,
  createdAt: '2026-11-27T20:32:26.502Z', updatedAt: '2026-11-27T20:32:26.502Z',
};
const webhook = {
  id: 'wh_000d64b8e2972c28', url: 'https://example.com/hook', events: ['analysis.complete'], active: true,
  created_at: '2026-11-27T20:32:31.865Z', delivery_count: 0, failure_count: 0,
};
const auditEvent = {
  id: 'e1', timestamp: '2026-11-27T20:32:26.526Z', method: 'GET', url: '/api/v1/health', statusCode: 200, action: 'read',
  duration_ms: 1, ip: '127.0.0.1', userAgent: 'node', resourceType: 'health', userId: 'user-admin', username: 'admin', role: 'admin',
};

// ── projects ───────────────────────────────────────────────────────────────

describe('projects', () => {
  it('list reads GET /api/v1/projects and shows never-analysed projects without a score', async () => {
    api.on('GET /api/v1/projects', { body: { data: [project, neverAnalysed], total: 2 } });
    const { output, exitCode } = await run('projects', 'list');
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'GET', path: '/api/v1/projects' });
    expect(last().headers['x-api-key']).toBe('rk_test');
    expect(output).toContain('sample');
    expect(output).toContain('not analysed');
  });

  it('show reads GET /api/v1/projects/{id}', async () => {
    api.on(`GET /api/v1/projects/${project.id}`, { body: { data: project } });
    const { output } = await run('projects', 'show', project.id);
    expect(output).toContain('https://example.com/r.git');
  });

  it('health-compare reads GET /api/v1/projects/compare/health and averages analysed projects only', async () => {
    api.on('GET /api/v1/projects/compare/health', { body: { data: [project, neverAnalysed], total: 2, avgHealth: 33 } });
    const { output } = await run('projects', 'health-compare');
    expect(last().path).toBe('/api/v1/projects/compare/health');
    expect(output).toContain('(1 analysed project(s))');
  });

  it('reports a 404 with the server message', async () => {
    api.on('GET /api/v1/projects/nope', { status: 404, body: { error: 'Not Found', message: 'Project not found' } });
    const { output, exitCode } = await run('projects', 'show', 'nope');
    expect(exitCode).toBe(1);
    expect(output).toContain('Not found (HTTP 404): Project not found');
  });
});

// ── secrets ────────────────────────────────────────────────────────────────

describe('secrets', () => {
  it('list reads GET /api/v1/secrets', async () => {
    api.on('GET /api/v1/secrets', { body: { data: [secret], total: 1 } });
    const { output } = await run('secrets', 'list');
    expect(output).toContain('DB_PASSWORD');
    expect(output).toContain('manual');
  });

  it('rotate resolves the key name and calls POST /api/v1/secrets/{id}/rotate', async () => {
    api.on('GET /api/v1/secrets', { body: { data: [secret], total: 1 } });
    api.on(`POST /api/v1/secrets/${secret.id}/rotate`, {
      body: { data: { ...secret, version: 2, lastRotated: '2026-11-27T20:43:33.774Z' }, message: 'Secret rotated to version 2' },
    });
    const { output, exitCode } = await run('secrets', 'rotate', 'DB_PASSWORD');
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'POST', path: `/api/v1/secrets/${secret.id}/rotate`, body: {} });
    expect(output).toContain('v1 → v2');
  });

  it('audit-log reads GET /api/v1/secrets/audit/log', async () => {
    api.on('GET /api/v1/secrets/audit/log', {
      body: { data: [{ id: 'a1', secretId: secret.id, secretKey: 'DB_PASSWORD', action: 'rotated', actor: 'api-user', timestamp: '2026-11-27T20:43:33.774Z', metadata: {} }], total: 1 },
    });
    const { output } = await run('secrets', 'audit-log');
    expect(output).toContain('ROTATED');
  });

  it('shows a 403 for non-admin roles', async () => {
    api.on('GET /api/v1/secrets', { status: 403, body: { error: 'Forbidden', message: 'This action requires the admin role' } });
    const { output, exitCode } = await run('secrets', 'list');
    expect(exitCode).toBe(1);
    expect(output).toContain('Permission denied (HTTP 403): This action requires the admin role');
  });
});

// ── analytics ──────────────────────────────────────────────────────────────

describe('analytics', () => {
  it('summary shows measured values: runs, findings, validated outcomes, recorded health', async () => {
    api.on('GET /api/v1/analytics/summary', {
      body: { data: { analysis_runs: 2, successful_runs: 2, total_findings: 31, open_opportunities: 27, opportunities_validated: 1, regressions: 0, health_score: 66, trends: [{ date: '2026-11-27', findings: 31, opportunities: 28, health: 66 }] } },
    });
    const { output } = await run('analytics', 'summary');
    expect(output).toContain('Analysis runs:            2 (2 successful)');
    expect(output).toContain('Findings (latest run):    31');
    expect(output).toContain('Validated by re-analysis: 1');
    expect(output).toContain('Health score:             66/100');
  });

  it('summary reports "no analysis yet" as information, not an error', async () => {
    api.on('GET /api/v1/analytics/summary', { status: 404, body: { error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet. Run POST /api/v1/analyze first.' } });
    const { output } = await run('analytics', 'summary');
    expect(output).toContain('has not run an analysis yet');
  });

  it('categories reads the array in data', async () => {
    api.on('GET /api/v1/analytics/top-categories', { body: { data: [{ name: 'security', count: 11, percentage: 35.5 }] } });
    const { output } = await run('analytics', 'categories');
    expect(output).toContain('security');
    expect(output).toContain('11 (35.5%)');
  });
});

// ── batch ──────────────────────────────────────────────────────────────────

describe('batch', () => {
  it('run posts absolute paths to /api/v1/batch/analyze', async () => {
    api.on('POST /api/v1/batch/analyze', { status: 202, body: { batch_id: 'batch_000001', status: 'pending', projects: [{ path: '/srv/a', status: 'pending' }] } });
    const { output } = await run('batch', 'run', '/srv/a');
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/batch/analyze', body: { projects: ['/srv/a'] } });
    expect(output).toContain('batch_000001');
  });

  it('status reads /api/v1/batch/status/{id} and shows per-project errors', async () => {
    api.on('GET /api/v1/batch/status/batch_000002', {
      body: { data: { batch_id: 'batch_000002', status: 'partial', options: {}, created_at: '2026-11-27T20:43:39.592Z', completed_at: '2026-11-27T20:43:39.630Z', projects: [
        { path: '/srv/a', status: 'completed', started_at: null, completed_at: null },
        { path: '/outside', status: 'failed', started_at: null, completed_at: null, error: 'Path "/outside" is not in the allowed directories.' },
      ] } },
    });
    const { output } = await run('batch', 'status', 'batch_000002');
    expect(output).toContain('partial');
    expect(output).toContain('not in the allowed directories');
  });

  it('history reads /api/v1/batch/history', async () => {
    api.on('GET /api/v1/batch/history', { body: { data: [{ batch_id: 'batch_000001', status: 'completed', projects: [{ path: '/srv/a', status: 'completed' }], options: {}, created_at: 'x', completed_at: 'y' }], total: 1 } });
    const { output } = await run('batch', 'history');
    expect(output).toContain('batch_000001');
  });
});

// ── audit ──────────────────────────────────────────────────────────────────

describe('audit', () => {
  it('list passes filters as query parameters to GET /api/v1/audit', async () => {
    api.on('GET /api/v1/audit', { body: { data: [auditEvent], total: 22, limit: 5, offset: 0 } });
    const { output } = await run('audit', 'list', '--limit', '5', '--action', 'write', '--status', '4xx');
    expect(last().path).toBe('/api/v1/audit');
    expect(new URLSearchParams(last().query)).toEqual(new URLSearchParams('action=write&status=4xx&limit=5'));
    expect(output).toContain('GET /api/v1/health');
    expect(output).toContain('Showing 1 of 22');
  });

  it('export prints the matching events as JSON', async () => {
    api.on('GET /api/v1/audit', { body: { data: [auditEvent], total: 1, limit: 1000, offset: 0 } });
    const { output } = await run('audit', 'export');
    expect(JSON.parse(output)).toMatchObject({ event_count: 1, total_matching: 1 });
  });
});

// ── notifications ──────────────────────────────────────────────────────────

describe('notifications', () => {
  it('channels reads GET /api/v1/notifications/channels', async () => {
    api.on('GET /api/v1/notifications/channels', { body: { data: [{ channel: 'console', description: 'Log to console', configured: true, config_hint: 'Always available' }], total: 1 } });
    const { output } = await run('notifications', 'channels');
    expect(output).toContain('console');
  });

  it('test reports a failed delivery as a failure (exit 1)', async () => {
    api.on('POST /api/v1/notifications/test', { body: { status: 'failed', channel: 'http', message: 'Test notification sent successfully', error: 'HTTP 500' } });
    const { output, exitCode } = await run('notifications', 'test', 'http', '--url', 'https://example.com/n');
    expect(last().body).toEqual({ channel: 'http', config: { url: 'https://example.com/n' } });
    expect(exitCode).toBe(1);
    expect(output).toContain('failed: HTTP 500');
    expect(output).not.toContain('sent successfully');
  });

  it('history reads GET /api/v1/notifications/history and filters by channel', async () => {
    api.on('GET /api/v1/notifications/history', { body: { data: [
      { id: 'n1', channel: 'console', message: 'Test', sent_at: '2026-11-27T20:32:26.506Z', status: 'sent' },
      { id: 'n2', channel: 'http', message: 'Test', sent_at: '2026-11-27T20:32:26.507Z', status: 'failed', error: 'boom' },
    ], total: 2, max_retained: 50 } });
    const { output } = await run('notifications', 'history', '--channel', 'http', '--json');
    expect(JSON.parse(output).map((n: { id: string }) => n.id)).toEqual(['n2']);
  });
});

// ── export ─────────────────────────────────────────────────────────────────

describe('export', () => {
  const record = { export_id: 'exp_81d2bc4b', format: 'csv', scope: 'findings', status: 'completed', download_url: '/api/v1/export/exp_81d2bc4b/download', record_count: 31, generated_at: '2026-11-27T20:43:56.018Z' };

  it('create posts { format, scope } and downloads the content with --output', async () => {
    api.on('POST /api/v1/export', { status: 201, body: { data: record } });
    api.on('GET /api/v1/export/exp_81d2bc4b/download', { body: 'id,title\n1,LLM calls without a timeout\n', contentType: 'text/csv' });
    const out = join(home, 'findings.csv');
    const { exitCode } = await run('export', 'create', 'findings', '--format', 'csv', '--output', out);
    expect(exitCode).toBe(0);
    expect(api.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/export', body: { format: 'csv', scope: 'findings' } });
    expect(await readFile(out, 'utf-8')).toContain('LLM calls without a timeout');
  });

  it('history reads GET /api/v1/export/history', async () => {
    api.on('GET /api/v1/export/history', { body: { data: [record], total: 1 } });
    const { output } = await run('export', 'history');
    expect(output).toContain('exp_81d2bc4b');
  });

  it('rejects unknown scopes locally', async () => {
    const { exitCode } = await run('export', 'create', 'everything');
    expect(exitCode).toBe(1);
    expect(api.requests).toHaveLength(0);
  });
});

// ── comparisons ────────────────────────────────────────────────────────────

describe('comparisons', () => {
  it('list numbers the runs from GET /api/v1/analysis/history (newest first)', async () => {
    api.on('GET /api/v1/analysis/history', { body: { data: [
      { id: 'r2', startedAt: '2026-11-27T20:32:31.817Z', completedAt: 'x', durationMs: 46, findingCount: 27, opportunityCount: 27, includeReasoning: false, status: 'success', error: null },
      { id: 'r1', startedAt: '2026-11-27T20:26:28.483Z', completedAt: 'x', durationMs: 129, findingCount: 31, opportunityCount: 28, includeReasoning: false, status: 'success', error: null },
    ], total: 2 } });
    const { output } = await run('comparisons', 'list', '--json');
    expect(JSON.parse(output)).toHaveLength(2);
  });

  it('diff maps --baseline <run> to the server\'s 0-based baseline index', async () => {
    api.on('GET /api/v1/analysis/compare', { body: { data: {
      comparison: { added_findings: 0, removed_findings: 4, changed_findings: 0, added_opportunities: 0, removed_opportunities: 1, severity_changes: [], summary: 'Compared run #2 against run #1. 4 finding(s) resolved.' },
      is_first_run: false,
      current: { run: 2, finding_count: 27, opportunity_count: 27, analyzed_at: 'b' },
      baseline: { run: 1, finding_count: 31, opportunity_count: 28, analyzed_at: 'a' },
    } } });
    const { output } = await run('comparisons', 'diff', '--baseline', '1');
    expect(last().query).toBe('baseline=0');
    expect(output).toContain('-4');
    expect(output).toContain('4 finding(s) resolved');
  });
});

// ── webhooks ───────────────────────────────────────────────────────────────

describe('webhooks', () => {
  it('list reads the array in data', async () => {
    api.on('GET /api/v1/webhooks', { body: { data: [webhook], total: 1 } });
    const { output } = await run('webhooks', 'list');
    expect(output).toContain('wh_000d64b8e2972c28');
  });

  it('add posts url and events', async () => {
    api.on('POST /api/v1/webhooks', { status: 201, body: { data: webhook } });
    await run('webhooks', 'add', '--url', 'https://example.com/hook', '--events', 'analysis.complete, policy.violation');
    expect(last().body).toEqual({ url: 'https://example.com/hook', events: ['analysis.complete', 'policy.violation'] });
  });

  it('remove uses DELETE /api/v1/webhooks/{id}', async () => {
    api.on(`DELETE /api/v1/webhooks/${webhook.id}`, { body: { data: { id: webhook.id, deleted: true } } });
    const { exitCode } = await run('webhooks', 'remove', webhook.id);
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'DELETE', path: `/api/v1/webhooks/${webhook.id}` });
  });

  it('disable uses PATCH /api/v1/webhooks/{id} with { active: false }', async () => {
    api.on(`PATCH /api/v1/webhooks/${webhook.id}`, { body: { data: { ...webhook, active: false } } });
    await run('webhooks', 'disable', webhook.id);
    expect(last()).toMatchObject({ method: 'PATCH', body: { active: false } });
  });

  it('test reports a failed delivery with its reason', async () => {
    api.on(`POST /api/v1/webhooks/${webhook.id}/test`, { body: { data: { delivered: false, webhook_id: webhook.id, payload: {}, delivery: { success: false, status_code: 405, duration_ms: 96, error: 'HTTP 405 Method Not Allowed' } } } });
    const { output, exitCode } = await run('webhooks', 'test', webhook.id);
    expect(exitCode).toBe(1);
    expect(output).toContain('HTTP 405 Method Not Allowed');
  });

  it('events reads GET /api/v1/webhooks/events', async () => {
    api.on('GET /api/v1/webhooks/events', { body: { data: [{ event: 'analysis.complete', description: 'Run finished' }] } });
    const { output } = await run('webhooks', 'events');
    expect(output).toContain('analysis.complete');
  });
});
