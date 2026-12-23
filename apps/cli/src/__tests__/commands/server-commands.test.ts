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

const ENV_KEYS = ['RECURRSIVE_API_URL', 'RECURRSIVE_API_KEY', 'RECURRSIVE_API_TOKEN', 'RECURRSIVE_CONFIG_DIR'];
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
  repository: 'https://example.com/r.git', language: 'typescript', frameworks: ['fastify'],
  healthScore: 66, lastAnalysis: '2026-11-27T20:32:31.864Z', createdAt: '2026-11-27T20:32:26.494Z', updatedAt: '2026-11-27T20:32:31.864Z',
};
const neverAnalysed = { ...project, id: 'b1', name: 'fresh', language: null, frameworks: [], healthScore: null, lastAnalysis: null };
const webhook = {
  id: 'wh_000d64b8e2972c28', url: 'https://example.com/hook', events: ['analysis.complete'], active: true, signed: false,
  created_at: '2026-11-27T20:32:31.865Z', delivery_count: 0, failure_count: 0,
};
const auditEvent = {
  id: 'e1', timestamp: '2026-11-27T20:32:26.526Z', method: 'GET', url: '/api/v1/health', statusCode: 200, action: 'read',
  duration_ms: 1, ip: '127.0.0.1', userAgent: 'node', resourceType: 'health', userId: 'user-admin', username: 'admin', role: 'admin',
};

// ── projects ───────────────────────────────────────────────────────────────

describe('projects', () => {
  it('list reads GET /api/v1/projects and shows never-analyzed projects without a score', async () => {
    api.on('GET /api/v1/projects', { body: { data: [project, neverAnalysed], total: 2 } });
    const { output, exitCode } = await run('projects', 'list');
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'GET', path: '/api/v1/projects' });
    expect(last().headers['x-api-key']).toBe('rk_test');
    expect(output).toContain('sample');
    expect(output).toContain('not analyzed');
  });

  it('show reads GET /api/v1/projects/{id}', async () => {
    api.on(`GET /api/v1/projects/${project.id}`, { body: { data: project } });
    const { output } = await run('projects', 'show', project.id);
    expect(output).toContain('https://example.com/r.git');
  });

  it('health-compare reads GET /api/v1/projects/compare/health and averages analyzed projects only', async () => {
    api.on('GET /api/v1/projects/compare/health', { body: { data: [project, neverAnalysed], total: 2, avgHealth: 33 } });
    const { output } = await run('projects', 'health-compare');
    expect(last().path).toBe('/api/v1/projects/compare/health');
    expect(output).toContain('(1 analyzed project)');
  });

  it('reports a 404 with the server message', async () => {
    api.on('GET /api/v1/projects/nope', { status: 404, body: { error: 'Not Found', message: 'Project not found' } });
    const { output, exitCode } = await run('projects', 'show', 'nope');
    expect(exitCode).toBe(1);
    expect(output).toContain('Not found (HTTP 404): Project not found');
  });
});


// ── analytics ──────────────────────────────────────────────────────────────

describe('analytics', () => {
  it('summary shows measured values: runs, findings, validated outcomes, recorded health', async () => {
    api.on('GET /api/v1/analytics/summary', {
      body: { data: { analysis_runs: 2, successful_runs: 2, total_findings: 31, open_opportunities: 27, opportunities_validated: 1, no_longer_detected: 2, regressions: 0, health_score: 66, trends: [{ date: '2026-11-27', findings: 31, opportunities: 28, health: 66 }] } },
    });
    const { output } = await run('analytics', 'summary');
    expect(output).toContain('Analysis runs on record:  2 (2 successful)');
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
  it('run posts what it is given (a project, a git URL, a server directory) to /api/v1/batch/analyze', async () => {
    api.on('POST /api/v1/batch/analyze', { status: 202, body: { data: { batch_id: 'batch_000001', status: 'pending', created_at: 'x', completed_at: null, projects: [
      { target: 'chatbot-ui', status: 'pending', started_at: null, completed_at: null },
      { target: 'https://example.com/r.git', status: 'pending', started_at: null, completed_at: null },
      { target: '/srv/a', status: 'pending', started_at: null, completed_at: null },
    ] } } });
    const { output } = await run('batch', 'run', 'chatbot-ui', 'https://example.com/r.git', '/srv/a');
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/batch/analyze', body: { projects: ['chatbot-ui', 'https://example.com/r.git', '/srv/a'] } });
    expect(output).toContain('batch_000001');
    expect(output).toContain('https://example.com/r.git');
  });

  it('refuses a path relative to this machine: the server reads directories, not this machine', async () => {
    for (const relative of ['./src/app', '../other', '.']) {
      const { output, exitCode } = await run('batch', 'run', relative);
      expect(output).toContain(`(not: ${relative})`);
      expect(exitCode).toBe(1);
    }
    expect(api.requests).toHaveLength(0);
  });

  it('status reads /api/v1/batch/status/{id} and shows each project, what its analysis found, and errors', async () => {
    api.on('GET /api/v1/batch/status/batch_000002', {
      body: { data: { batch_id: 'batch_000002', status: 'partial', created_at: '2026-11-27T20:43:39.592Z', completed_at: '2026-11-27T20:43:39.630Z', projects: [
        { target: 'sample', project: { id: 'p1', slug: 'sample', name: 'Sample app' }, status: 'completed', started_at: null, completed_at: null, findings_count: 31, opportunities_count: 12 },
        { target: '/outside', status: 'failed', started_at: null, completed_at: null, error: 'Path "/outside" is not in the allowed directories.' },
      ] } },
    });
    const { output, exitCode } = await run('batch', 'status', 'batch_000002');
    expect(output).toContain('partial');
    expect(output).toContain('Sample app (sample)');
    expect(output).toMatch(/completed\W+31\W+12/);
    expect(output).toContain('/outside');
    expect(output).toContain('not in the allowed directories');
    expect(exitCode).toBe(0);
  });

  it('history reads /api/v1/batch/history', async () => {
    api.on('GET /api/v1/batch/history', { body: { data: [{ batch_id: 'batch_000001', status: 'completed', projects: [{ target: '/srv/a', status: 'completed' }], created_at: 'x', completed_at: 'y' }], total: 1 } });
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
    api.on('GET /api/v1/notifications/channels', { body: { data: [{ channel: 'slack', description: 'Analysis results and failures, posted to Slack', configured: true, config_hint: 'Set SLACK_WEBHOOK_URL on the server.' }], total: 1 } });
    const { output } = await run('notifications', 'channels');
    expect(output).toContain('slack');
  });

  it('test refuses a channel that does not exist (console and HTTP are not channels)', async () => {
    const { output, exitCode } = await run('notifications', 'test', 'http', '--url', 'https://example.com/n');
    expect(exitCode).toBe(1);
    expect(output).toContain('Valid channels: slack');
  });

  it('test reports a failed delivery as a failure (exit 1)', async () => {
    api.on('POST /api/v1/notifications/test', { body: { status: 'failed', channel: 'slack', message: 'Test notification sent successfully', error: 'HTTP 500' } });
    const { output, exitCode } = await run('notifications', 'test', 'slack', '--url', 'https://hooks.slack.com/services/T/B/x');
    expect(last().body).toEqual({ channel: 'slack', config: { webhookUrl: 'https://hooks.slack.com/services/T/B/x' } });
    expect(exitCode).toBe(1);
    expect(output).toContain('failed: HTTP 500');
    expect(output).not.toContain('sent successfully');
  });

  it('history reads GET /api/v1/notifications/history and filters by channel', async () => {
    api.on('GET /api/v1/notifications/history', { body: { data: [
      { id: 'n1', channel: 'slack', message: 'Test', sent_at: '2026-11-27T20:32:26.506Z', status: 'sent' },
      { id: 'n2', channel: 'http', message: 'Test', sent_at: '2026-11-27T20:32:26.507Z', status: 'failed', error: 'boom' },
    ], total: 2, max_retained: 50 } });
    const { output } = await run('notifications', 'history', '--channel', 'http', '--json');
    expect(JSON.parse(output).map((n: { id: string }) => n.id)).toEqual(['n2']);
  });
});

// ── projects report ────────────────────────────────────────────────────────

describe('projects report', () => {
  it('gets the server\'s one report of the project, and writes it to --output', async () => {
    api.on('GET /api/v1/reports/markdown', { body: '# Recurrsive report: api\n\nAll 3 open opportunities.\n', contentType: 'text/markdown' });
    const out = join(home, 'reports', 'api.md');
    const { exitCode } = await run('projects', 'report', 'api', '--output', out);
    expect(exitCode).toBe(0);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/api/v1/reports/markdown' });
    expect(await readFile(out, 'utf-8')).toBe('# Recurrsive report: api\n\nAll 3 open opportunities.\n');
  });

  it('prints it, and nothing else, without --output; `md` is Markdown', async () => {
    api.on('GET /api/v1/reports/markdown', { body: '# Recurrsive report: api\n', contentType: 'text/markdown' });
    const { output, exitCode } = await run('projects', 'report', 'api', '--format', 'md');
    expect(exitCode).toBe(0);
    expect(output).toBe('# Recurrsive report: api\n');
  });

  it('rejects a format the report does not have before asking the server', async () => {
    const { exitCode, output } = await run('projects', 'report', 'api', '--format', 'csv');
    expect(exitCode).toBe(1);
    expect(output).toContain('Valid formats');
    expect(api.requests).toHaveLength(0);
  });

  it('says so when the project was never analyzed, and exits with 1', async () => {
    api.on('GET /api/v1/reports/json', { status: 404, body: { error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet. Run POST /api/v1/analyze first.' } });
    const { exitCode, output } = await run('projects', 'report', 'never', '--format', 'json');
    expect(exitCode).toBe(1);
    expect(output).toContain('Could not get the report of project never');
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

  it('list says how long each run took, and how much of it the model did', async () => {
    const row = { completedAt: 'x', findingCount: 27, opportunityCount: 27, status: 'success', error: null };
    api.on('GET /api/v1/analysis/history', { body: { data: [
      { ...row, id: 'r2', startedAt: '2026-12-23T03:07:00.000Z', durationMs: 287_000, includeReasoning: true, explanations: { duration_ms: 245_000 } },
      { ...row, id: 'r1', startedAt: '2026-12-12T18:56:00.000Z', durationMs: 42_000, includeReasoning: false },
    ], total: 2 } });
    const { output } = await run('comparisons', 'list');
    expect(output).toContain("4m 47s, 4m 5s of it for the model's explanations");
    expect(output).toMatch(/42s\s/);
  });

  const twoRuns = { body: { data: [
    { id: 'r3', startedAt: '2026-11-27T20:40:00.000Z', completedAt: 'x', durationMs: 46, findingCount: 27, opportunityCount: 27, includeReasoning: false, status: 'success', error: null },
    { id: 'r2', startedAt: '2026-11-27T20:32:31.817Z', completedAt: null, durationMs: 5, findingCount: 0, opportunityCount: 0, includeReasoning: false, status: 'error', error: 'clone failed' },
    { id: 'r1', startedAt: '2026-11-27T20:26:28.483Z', completedAt: 'x', durationMs: 129, findingCount: 31, opportunityCount: 28, includeReasoning: false, status: 'success', error: null },
  ], total: 3 } };

  it('diff names the baseline run by its ID and shows the server\'s differences', async () => {
    api.on('GET /api/v1/analysis/history', twoRuns);
    api.on('GET /api/v1/analysis/compare', { body: { data: {
      comparison: { finding_delta: -4, opportunity_delta: -1, summary: 'Findings 31 → 27 (-4), opportunities 28 → 27 (-1).' },
      is_first_run: false,
      current: { run_id: 'r3', finding_count: 27, opportunity_count: 27, analyzed_at: 'b' },
      baseline: { run_id: 'r1', finding_count: 31, opportunity_count: 28, analyzed_at: 'a' },
    } } });
    const { output } = await run('comparisons', 'diff', '--baseline', '1');
    expect(last().query).toBe('baseline=r1');
    expect(output).toContain('Run 1 (baseline)');
    expect(output).toContain('Run 3 (latest)');
    expect(output).toContain('-4');
    expect(output).toContain('-1');
  });

  it('diff refuses a failed run as the baseline, and a run number that is not listed', async () => {
    api.on('GET /api/v1/analysis/history', twoRuns);
    const failed = await run('comparisons', 'diff', '--baseline', '2');
    expect(failed.output).toContain('Run 2 failed');
    expect(failed.exitCode).toBe(1);
    const missing = await run('comparisons', 'diff', '--baseline', '9');
    expect(missing.output).toContain('1 = oldest, 3 = newest');
    expect(missing.exitCode).toBe(1);
    expect(api.requests.filter((r) => r.path === '/api/v1/analysis/compare')).toHaveLength(0);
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
    await run('webhooks', 'add', '--url', 'https://example.com/hook', '--events', 'analysis.complete, outcome.regressed');
    expect(last().body).toEqual({ url: 'https://example.com/hook', events: ['analysis.complete', 'outcome.regressed'] });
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
