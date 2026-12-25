/**
 * `recurrsive ask`, and the project a command is about when nobody names one.
 * The API's answers are those of the real server's shapes; the repository is
 * a real one.
 */

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTerminal } from '../../commands/ask.js';
import { startFakeApi, type FakeApi } from '../helpers/fake-api.js';
import { runCli } from '../helpers/run-cli.js';

let api: FakeApi;
let here = '';
let told = '';

const CARD = { id: 'c1', says: 'Accept 1 opportunity', about: [{ title: 'SQL built from input', page: '/x' }], reason: 'It is reachable.', state: 'open', why: null };
const events = (message: object): string => [
  { is: 'conversation', id: 'talk', title: 't' }, { is: 'aside' }, { is: 'step', step: { id: 's', says: 'Reading what needs somebody', ok: null } }, { is: 'step_done', id: 's', ok: true }, { is: 'text', piece: 'Fix' },
  { is: 'done', message: { text: 'Fix **this** first: [SQL built from input](/projects/web/opportunities/o1).', cards: [], model: 'a-model', unfinished: null, why: null, ...message } },
].map((e) => `data: ${JSON.stringify(e)}\n\n`).join(': …\n\n');

beforeAll(async () => { api = await startFakeApi(); });
afterAll(() => api.close());
beforeEach(async () => {
  here = await mkdtemp(join(tmpdir(), 'recurrsive-here-'));
  vi.stubEnv('RECURRSIVE_CONFIG_DIR', join(here, '.config'));
  vi.stubEnv('RECURRSIVE_API_URL', api.url);
  vi.stubEnv('RECURRSIVE_API_KEY', 'rk_x');
  vi.stubEnv('RECURRSIVE_PROJECT', undefined);
  told = '';
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => { told += String(text); return true; });
  api.requests.length = 0;
  api.routes.clear();
  api.on('GET /api/v1/projects', { body: { data: [
    { slug: 'web', name: 'Web', repository: 'https://github.com/acme/web.git', branch: null },
    { slug: 'web-next', name: 'Web, next', repository: 'https://github.com/acme/web', branch: 'next' },
    { slug: 'api', name: 'API', repository: 'https://github.com/acme/api', branch: null },
  ] } });
  api.on('GET /.well-known/oauth-authorization-server', { body: { issuer: api.url, authorization_endpoint: 'https://app.example.test/connect' } });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  delete process.env['RECURRSIVE_PROJECT'];
  await rm(here, { recursive: true, force: true });
});

const repository = (origin: string, branch = 'main'): void => {
  execFileSync('git', ['init', '--quiet', `--initial-branch=${branch}`], { cwd: here });
  execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: here });
};
const asked = () => api.requests.find((r) => r.path === '/api/v1/ask')?.body;

describe('recurrsive ask', () => {
  it('asks about the repository it is run in, says what is looked up, and shows the answer with where its links lead', async () => {
    repository('git@github.com:Acme/Web.git');
    api.on('POST /api/v1/ask', { contentType: 'text/event-stream', body: events({}) });
    const { output, exitCode } = await runCli(here, 'ask', 'what', 'first?');
    expect(exitCode).toBe(0);
    expect(asked()).toEqual({ question: 'what first?', project: 'web' });
    expect(told).toContain('Project: Web, the repository you are in');
    expect(told).toContain('Reading what needs somebody…');
    expect(output).toContain('Fix this first: SQL built from input (https://app.example.test/projects/web/opportunities/o1).');
    expect(output).toContain('Written by a-model: it can be wrong.');
  });

  it('proposes a change and does nothing unless somebody at a terminal says yes', async () => {
    api.on('POST /api/v1/ask', { contentType: 'text/event-stream', body: events({ cards: [CARD] }) });
    const { output } = await runCli(here, 'ask', 'accept it');
    expect(output).toMatch(/Accept 1 opportunity: SQL built from input[\s\S]*With the reason: It is reachable\.[\s\S]*Proposed, and not done/);
    expect(api.requests.some((r) => r.path.includes('/cards/'))).toBe(false);
  });

  it('goes on with the last conversation, and says why an answer is not whole or none was made', async () => {
    api.on('GET /api/v1/ask/conversations', { body: { data: [{ id: 'talk' }] } });
    api.on('POST /api/v1/ask', { contentType: 'text/event-stream', body: events({ text: '', unfinished: 'budget_spent', why: 'The day\'s budget is spent.' }) });
    const cut = await runCli(here, 'ask', '--continue', 'and then?');
    expect(asked()).toEqual({ question: 'and then?', conversation: 'talk' });
    expect([cut.exitCode, cut.output]).toEqual([1, expect.stringContaining('budget is spent')]);

    api.on('POST /api/v1/ask', { status: 409, body: { error: 'Conflict', message: 'No model is configured on this server.', code: 'NO_MODEL' } });
    const none = await runCli(here, 'ask', 'anything?');
    expect([none.exitCode, none.output]).toEqual([1, expect.stringContaining('No model is configured on this server')]);
  });

  it('shows a link as its words alone where the dashboard is not known', () => {
    expect(inTerminal('See [this](/rules) and [that](https://example.test).', null)).toBe('See this and [that](https://example.test).');
  });
});

describe('the project a command is about', () => {
  const several = () => {
    api.on('GET /api/v1/analytics/summary', (req) => (new URLSearchParams(req.query).get('project')
      ? { status: 404, body: { error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet.' } }
      : { status: 400, body: { error: 'Bad Request', code: 'PROJECT_REQUIRED', message: 'This server has 3 projects (web, web-next, api): name the one to read with ?project=<slug>.' } }));
  };

  it('is that of the repository it is run in, on the branch that is a project of its own when there is one', async () => {
    several();
    repository('https://github.com/acme/web', 'next');
    const { output } = await runCli(here, 'analytics', 'summary');
    expect(told).toContain('Project: Web, next, the repository you are in');
    expect(output).toContain('The server has not run an analysis');
  });

  it('is asked for where the repository is none of them, or there is none', async () => {
    several();
    expect((await runCli(here, 'analytics', 'summary')).output).toContain('--project <slug>');
    repository('https://github.com/acme/elsewhere');
    expect((await runCli(here, 'analytics', 'summary')).output).toContain('--project <slug>');
  });
});
