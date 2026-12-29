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
import { PRODUCT } from '#core';

const ENV_KEYS = [PRODUCT.setting('API_URL'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN'), PRODUCT.setting('CONFIG_DIR'), PRODUCT.setting('PROJECT')];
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
  home = await mkdtemp(join(tmpdir(), 'home-'));
  process.env[PRODUCT.setting('CONFIG_DIR')] = join(home, PRODUCT.folder);
  process.env[PRODUCT.setting('API_URL')] = api.url;
  process.env[PRODUCT.setting('API_KEY')] = 'rk_test';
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
const standing = {
  gate: { verdict: 'fail', summary: '2 open opportunities fail the gate.', not_judged: [] },
  asks: [{ key: 'fails_gate', title: 'Fails the gate', count: 2 }], asked: '2 to clear for the gate', summary: 'Fails the gate: 2 to clear for the gate', open: 2,
  next: { id: '0c2f7a11-6b1e-4c1c-9a53-0d6a3f1f9f10', title: 'Outbound calls without a timeout', severity: 'high', action: 'decide' },
};
const neverAnalysed = { ...project, id: 'b1', name: 'fresh', slug: 'fresh', language: null, frameworks: [], healthScore: null, lastAnalysis: null, standing: null };
const webhook = {
  id: 'wh_000d64b8e2972c28', address: 'https://hooks.slack.com/services/T0/B0/…abcd', format: 'slack', sends: 'Analyses that fail, of every project', events: ['analysis.failed'], min_severity: 'high', projects: null,
  active: true, signed: false, created_at: '2026-11-27T20:32:31.865Z', delivery_count: 1, failure_count: 1, last_delivery: { at: '2026-11-27T20:32:32.000Z', event: 'test', status: 'failure', error: 'HTTP 404 Not Found' },
};
const auditEvent = {
  id: 'e1', timestamp: '2026-11-27T20:32:26.526Z', method: 'GET', url: '/api/v1/health', statusCode: 200, action: 'read',
  duration_ms: 1, ip: '127.0.0.1', userAgent: 'node', resourceType: 'health', userId: 'user-admin', username: 'admin', role: 'admin',
};

// ── projects ───────────────────────────────────────────────────────────────

describe('projects', () => {
  it('list reads GET /api/v1/projects and says, in the server\'s order, where each stands and what to do next', async () => {
    api.on('GET /api/v1/projects', { body: { data: [{ ...project, standing }, neverAnalysed], total: 2 } });
    const { output, exitCode } = await run('projects', 'list');
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'GET', path: '/api/v1/projects' });
    expect(last().headers['x-api-key']).toBe('rk_test');
    expect(output).toMatch(/sample {2}sample {2}health 66 · analyzed 2026-11-27 20:32\n\s+Fails the gate: 2 to clear for the gate\n\s+Next: .*Outbound calls without a timeout {2}0c2f7a11/);
    expect(output).toMatch(/fresh {2}fresh\s+Not analyzed yet/);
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

  it('analyze asks for several, then waits for each and says which one failed; --all is every project', async () => {
    const other = { ...project, id: 'c1', name: 'Other', slug: 'other' };
    const status = (phase: string, error: string | null = null) => ({ phase, progress: phase === 'complete' ? 100 : 0, message: '', startedAt: null, completedAt: null, error, waiting: null });
    api.on('GET /api/v1/projects', { body: { data: [project, other], total: 2 } });
    api.on('POST /api/v1/analyze', (request) => ({ status: 202, body: { message: 'Analysis queued', project: new URLSearchParams(request.query).get('project') === 'other' ? other : project, status: status('collecting') } }));
    api.on('GET /api/v1/analysis/status', (request) => ({ body: { data: new URLSearchParams(request.query).get('project') === 'c1' ? status('error', 'the clone was refused') : status('complete') } }));
    api.on('GET /api/v1/analysis/history', { body: { data: [{ status: 'success', findingCount: 3, opportunityCount: 1 }], total: 1 } });
    for (const words of [['sample', 'other'], ['--all']]) {
      api.requests.length = 0;
      const { output, exitCode } = await run('projects', 'analyze', ...words, '--wait');
      expect(api.requests.filter((r) => r.method === 'POST').map((r) => r.query)).toEqual(['project=sample', 'project=other']);
      expect(output).toContain('sample: Analysis complete: 3 findings, 1 open opportunity');
      expect(output).toContain('Other: The analysis failed: the clone was refused');
      expect(exitCode).toBe(1);
    }
    const { output } = await run('projects', 'analyze', 'sample', 'other', '--json');
    expect((JSON.parse(output) as Array<{ project: { slug: string } }>).map((r) => r.project.slug)).toEqual(['sample', 'other']);
  }, 30_000);

  it('analyze takes a git URL or a directory of the server, and refuses a path of this machine', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis started', project, status: { phase: 'collecting', progress: 0, message: '', startedAt: null, completedAt: null, error: null, waiting: null } } });
    await run('projects', 'analyze', 'https://example.com/r.git');
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/analyze', query: '', body: { gitUrl: 'https://example.com/r.git' } });
    await run('projects', 'analyze', '/srv/a');
    expect(last()).toMatchObject({ body: { path: '/srv/a' } });
    api.requests.length = 0;
    const { output, exitCode } = await run('projects', 'analyze', './src/app');
    expect(output).toContain('(not: ./src/app)');
    expect(exitCode).toBe(1);
    expect(api.requests).toHaveLength(0);
  });

  it('reports a 404 with the server message', async () => {
    api.on('GET /api/v1/projects/nope', { status: 404, body: { error: 'Not Found', message: 'Project not found' } });
    const { output, exitCode } = await run('projects', 'show', 'nope');
    expect(exitCode).toBe(1);
    expect(output).toContain('Not found (HTTP 404): Project not found');
  });

  // The server's status of an analysis, as GET /api/v1/analysis/status gives it
  const status = (phase: string, more: Record<string, unknown> = {}) =>
    ({ phase, progress: phase === 'complete' ? 100 : 0, message: '', startedAt: '2026-12-24T20:00:00.000Z', completedAt: null, error: null, waiting: null, ...more });
  const named = { id: project.id, name: project.name, slug: project.slug };

  it('analyze asks POST /api/v1/analyze for the project it names, and says how to wait for it', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis started', project: named, status: status('collecting', { message: 'Starting analysis…' }) } });
    const { output, exitCode } = await run('projects', 'analyze', 'sample');
    expect(exitCode).toBe(0);
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/analyze', query: 'project=sample', body: {} });
    expect(output).toContain('sample: analysis started');
    expect(output).toContain(`${PRODUCT.command} projects analyze sample --wait`);
  });

  it('analyze says whether the model is asked only when the command says it: otherwise the server\'s setting decides', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis started', project: named, status: status('collecting') } });
    await run('projects', 'analyze', 'sample', '--no-explain');
    expect(last().body).toEqual({ include_reasoning: false });
    await run('projects', 'analyze', 'sample', '--explain');
    expect(last().body).toEqual({ include_reasoning: true });
    // The server's refusal is said as the server says it
    api.on('POST /api/v1/analyze', { status: 403, body: { error: 'Forbidden', message: 'Explanations are turned off for this server: an admin turns them on under Settings.', code: 'REASONING_OFF' } });
    const refused = await run('projects', 'analyze', 'sample', '--explain');
    expect(refused.exitCode).toBe(1);
    expect(refused.output).toContain('Explanations are turned off for this server');
  });

  it('analyze without an id leaves the project to --project, or to the server that has one', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis queued: it is next.', project: named, status: status('complete', { waiting: { ahead: 0 } }) } });
    await run('projects', 'analyze');
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/analyze', query: '' });
    const scoped = await run('--project', 'sample', 'projects', 'analyze');
    expect(last()).toMatchObject({ method: 'POST', path: '/api/v1/analyze', query: 'project=sample' });
    expect(scoped.output).toContain('sample: analysis queued: it is next.');
  });

  it('analyze --wait follows the analysis from its place in the line to its end, saying each step once', async () => {
    // The status of the analysis before it reads complete: while this one waits, that is not its end
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis queued: 1 analysis runs before it.', project: named, status: status('complete', { waiting: { ahead: 1 } }) } });
    const steps = [status('collecting', { message: 'Fetching the repository…' }), status('collecting', { message: 'Fetching the repository…' }), status('complete', { message: '12 opportunities' })];
    api.on('GET /api/v1/analysis/status', () => ({ body: { data: steps.shift() ?? status('complete') } }));
    api.on('GET /api/v1/analysis/history', { body: { data: [{ status: 'success', findingCount: 34, opportunityCount: 12, healthScore: 62, commit: '0123456789abcdef' }, { status: 'success', findingCount: 40, opportunityCount: 14, healthScore: 58 }], total: 2 } });
    const { output, exitCode } = await run('projects', 'analyze', 'sample', '--wait');
    expect(exitCode).toBe(0);
    expect(api.requests.filter((r) => r.path === '/api/v1/analysis/status').every((r) => r.query === `project=${project.id}`)).toBe(true);
    expect(last()).toMatchObject({ method: 'GET', path: '/api/v1/analysis/history', query: `project=${project.id}` });
    expect(output).toContain('waits its turn (1 analysis runs before it)');
    expect(output.match(/collecting: Fetching the repository… \(0%\)/g)).toHaveLength(1);
    expect(output).toContain('Analysis complete: 34 findings, 12 open opportunities, health 62 (commit 0123456)');
    expect(output).toContain(`${PRODUCT.command} projects report sample`);
  }, 20_000);

  it('analyze --wait waits for the analysis already running, and exits 1 when it fails', async () => {
    api.on('POST /api/v1/analyze', { status: 409, body: { error: 'Conflict', message: 'sample is being analyzed now; its results follow when it finishes.', code: 'ANALYSIS_RUNNING' } });
    const steps = [status('analyzing', { progress: 60, message: 'Running rules' }), status('error', { message: 'Analysis failed: out of memory', error: 'out of memory' })];
    api.on('GET /api/v1/analysis/status', () => ({ body: { data: steps.shift() ?? status('error', { error: 'out of memory' }) } }));
    const { output, exitCode } = await run('projects', 'analyze', 'sample', '--wait');
    expect(exitCode).toBe(1);
    expect(output).toContain('sample is being analyzed now; its results follow when it finishes. Waiting for that analysis, started 2026-12-24T20:00:00.000Z.');
    expect(output).toContain('analyzing: Running rules (60%)');
    expect(output).toContain('The analysis failed: out of memory');

    // Without --wait the refusal is the answer
    const refused = await run('projects', 'analyze', 'sample');
    expect(refused.exitCode).toBe(1);
    expect(refused.output).toContain('sample is being analyzed now');
  }, 20_000);

  it('analyze --wait --json prints the project and how its analysis ended, and nothing else', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { message: 'Analysis started', project: named, status: status('collecting') } });
    api.on('GET /api/v1/analysis/status', { body: { data: status('complete', { completedAt: '2026-12-24T20:00:09.000Z' }) } });
    const { output, exitCode } = await run('projects', 'analyze', 'sample', '--wait', '--json');
    expect(exitCode).toBe(0);
    // What it found could not be read (no such route here): the analysis completed all the same
    expect(JSON.parse(output)).toEqual({ project: named, status: expect.objectContaining({ phase: 'complete', completedAt: '2026-12-24T20:00:09.000Z' }) });
  }, 20_000);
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

// ── projects report ────────────────────────────────────────────────────────

describe('projects report', () => {
  it('gets the server\'s one report of the project, and writes it to --output', async () => {
    api.on('GET /api/v1/reports/markdown', { body: `# ${PRODUCT.name} report: api\n\nAll 3 open opportunities.\n`, contentType: 'text/markdown' });
    const out = join(home, 'reports', 'api.md');
    const { exitCode } = await run('projects', 'report', 'api', '--output', out);
    expect(exitCode).toBe(0);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]).toMatchObject({ method: 'GET', path: '/api/v1/reports/markdown' });
    expect(await readFile(out, 'utf-8')).toBe(`# ${PRODUCT.name} report: api\n\nAll 3 open opportunities.\n`);
  });

  it('prints it, and nothing else, without --output; `md` is Markdown', async () => {
    api.on('GET /api/v1/reports/markdown', { body: `# ${PRODUCT.name} report: api\n`, contentType: 'text/markdown' });
    const { output, exitCode } = await run('projects', 'report', 'api', '--format', 'md');
    expect(exitCode).toBe(0);
    expect(output).toBe(`# ${PRODUCT.name} report: api\n`);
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

// ── analyses ───────────────────────────────────────────────────────────────

describe('analyses', () => {
  const run3 = (id: string, day: number, findingCount: number, opportunityCount: number, more: object = {}) =>
    ({ id, startedAt: `2026-12-${day}T12:00:00.000Z`, completedAt: 'x', durationMs: 42_000, findingCount, opportunityCount, status: 'success', error: null, ...more });
  const serve = (): void => {
    api.on('GET /api/v1/analysis/history', { body: { data: [
      run3('r4', 14, 27, 26, { durationMs: 287_000, explanations: { duration_ms: 245_000 } }), run3('r3', 13, 0, 0, { completedAt: null, status: 'error', error: 'clone failed' }), run3('r2', 12, 31, 28), run3('r1', 11, 90, 60),
    ], total: 4 } });
    api.on('GET /api/v1/timeline/snapshots', { body: { data: [{ id: 'r4', overall_health: 72, same_scale: true }, { id: 'r2', overall_health: 66, same_scale: true }, { id: 'r1', overall_health: 20, same_scale: false }], total: 3 } });
  };

  it('lists each once, one that failed with why, and holds the latest against the one before', async () => {
    serve();
    const { output } = await run('analyses');
    expect(output).toMatch(/4 .*2026-12-14T12:00:00\.000Z.* 72 .* 27 .* 26 .*4 min 47 s, 4 min 5 s of it for the model's explanations/);
    expect(output).toMatch(/3 .*failed.*clone failed/);
    expect(output).toContain('20 (earlier scale)');
    expect(output).toContain('Analysis 4 against 2:');
    expect(output).toContain('66 → 72 (+6)');
    expect(output).toContain('31 → 27 (-4)');
    expect(output).toContain('28 → 26 (-2)');
    expect(output).toContain('4 analyses');
  });

  it('holds it against the one named, and says no health where it was scored on another scale', async () => {
    serve();
    const { output } = await run('analyses', '--against', '1');
    expect(output).toContain('Analysis 4 against 1:');
    expect(output).toContain('90 → 27 (-63)');
    expect(output.slice(output.indexOf('Analysis 4 against 1:'))).not.toContain('Health');
  });

  it('refuses one that failed, that is not listed, or that is the latest itself', async () => {
    serve();
    for (const [number, why] of [['3', 'Analysis 3 failed'], ['9', '1, the oldest, to 4'], ['4', 'is the latest itself']] as const) {
      const refused = await run('analyses', '--against', number);
      expect(refused.output).toContain(why);
      expect(refused.exitCode).toBe(1);
    }
  });

  it('gives every one as JSON, each with its number and its health', async () => {
    serve();
    const listed = JSON.parse((await run('analyses', '--json')).output);
    expect(listed.map((a: { number: number; health: number | null }) => [a.number, a.health])).toEqual([[4, 72], [3, null], [2, 66], [1, 20]]);
  });

  it('says so where nothing was analyzed yet', async () => {
    api.on('GET /api/v1/analysis/history', { body: { data: [], total: 0 } });
    expect((await run('analyses')).output).toContain('has not analyzed this project yet');
  });
});

// ── webhooks ───────────────────────────────────────────────────────────────

describe('webhooks', () => {
  it('list says where each posts, what it is sent and how the latest went', async () => {
    api.on('GET /api/v1/webhooks', { body: { data: [webhook, { ...webhook, id: 'wh_2', active: false, last_delivery: null }], total: 2 } });
    const { output } = await run('webhooks', 'list');
    for (const said of ['https://hooks.slack.com/services/T0/B0/…abcd', 'wh_000d64b8e2972c28', 'Analyses that fail, of every project', 'test not delivered: HTTP 404 Not Found', '1 delivery, 1 failed', 'slack · paused', 'nothing sent yet', '2 webhooks']) expect(output).toContain(said);
  });

  it('add needs an address alone; what is said beside it is sent, and what is not is left to the server', async () => {
    api.on('POST /api/v1/webhooks', { status: 201, body: { data: webhook } });
    const { output } = await run('webhooks', 'add', 'https://example.com/hook');
    expect(last().body).toEqual({ url: 'https://example.com/hook' });
    expect(output).toContain('test not delivered: HTTP 404 Not Found');
    await run('webhooks', 'add', 'https://example.com/hook', '--events', 'analysis.complete, outcome.regressed', '--min-severity', 'medium', '--projects', 'app, site', '--format', 'json', '--secret', 's');
    expect(last().body).toEqual({ url: 'https://example.com/hook', events: ['analysis.complete', 'outcome.regressed'], min_severity: 'medium', projects: ['app', 'site'], format: 'json', secret: 's' });
  });

  it('change sends what is given and nothing else, and needs something to change', async () => {
    api.on(`PATCH /api/v1/webhooks/${webhook.id}`, { body: { data: webhook } });
    await run('webhooks', 'change', webhook.id, '--projects', 'all', '--url', 'https://example.com/other');
    expect(last()).toMatchObject({ method: 'PATCH', body: { url: 'https://example.com/other', projects: null } });
    const nothing = await run('webhooks', 'change', webhook.id);
    expect(nothing.exitCode).toBe(1);
    expect(nothing.output).toContain('Say what to change: --events');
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
    api.on(`POST /api/v1/webhooks/${webhook.id}/test`, { body: { data: { webhook, delivery: { success: false, status_code: 405, duration_ms: 96, error: 'HTTP 405 Method Not Allowed' } } } });
    const { output, exitCode } = await run('webhooks', 'test', webhook.id);
    expect(exitCode).toBe(1);
    expect(output).toContain('HTTP 405 Method Not Allowed');
  });

  it('events lists what a webhook may ask for, and what each form is sent when nobody says', async () => {
    api.on('GET /api/v1/webhooks/events', { body: { data: [{ event: 'analysis.complete', description: 'Run finished' }, { event: 'analysis.failed', description: 'Run failed' }] } });
    api.on('GET /api/v1/webhooks/formats', { body: { data: [{ format: 'json', name: 'JSON', events: ['analysis.complete', 'analysis.failed'], min_severity: 'info' }, { format: 'slack', name: 'Slack', events: ['analysis.failed'], min_severity: 'high' }] } });
    const { output } = await run('webhooks', 'events');
    expect(output).toMatch(/analysis\.complete │ Run finished/);
    expect(output).toMatch(/json\s+│ JSON\s+│ every one\s+│ info/);
    expect(output).toMatch(/slack │ Slack │ analysis\.failed │ high/);
  });
});
