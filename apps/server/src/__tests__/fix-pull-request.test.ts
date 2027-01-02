/**
 * A proven fix opened as a pull request, end to end on the real server: a
 * real git server holds the repository, a real analysis finds the case and
 * the rules prove the fix; the model is scripted, and the system that
 * reviews the code is a stand-in beside that git server. The branch is pushed
 * there by git, so what is opened is cloned and analyzed as any other.
 */

import { execFileSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server and the stand-in listen on 127.0.0.1
});

import { asText } from '../connections/words.js';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';
import { eventually, waitWhile } from './helpers/eventually.js';
import { startTeamSystem, type TeamSystem } from './helpers/team-system.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { scriptedModel } from './helpers/scripted-model.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

const SOURCE = [
  "import express from 'express';",
  "import { Pool } from 'pg';",
  'const app = express();',
  'const db = new Pool();',
  "app.get('/orders', async (req, res) => {",
  '  const found = await db.query(`SELECT * FROM orders WHERE name = \'${req.query.name}\'`); // déjà vu',
  '  res.json(found.rows);',
  '});',
  'app.listen(3000);',
  '',
].join('\n');
const BOUND = "  const found = await db.query('SELECT * FROM orders WHERE name = $1', [req.query.name]); // déjà vu";
const SAYS = 'Binds the name, as @octocat asked: fixes #7 and https://example.test/8.';

const headers = Object.fromEntries(await Promise.all((['admin', 'analyst', 'viewer'] as const).map(async (role) => [role, { authorization: `Bearer ${(await signIn(role, `pull-${role}`)).token}` }] as const))) as Record<'admin' | 'analyst' | 'viewer', { authorization: string }>;
let app: FastifyInstance;
let git: GitServer;
let model: Awaited<ReturnType<typeof scriptedModel>>;
let api: TeamSystem;
let project = '';
let id = '';
let finding = '';

const inRepository = (...args: string[]): string => execFileSync('git', ['-C', git.repository, ...args], { stdio: 'pipe' }).toString();
const page = async () => (await app.inject({ url: `/api/v1/opportunities/${id}?project=${project}`, headers: headers.admin })).json().data;
const press = (as: keyof typeof headers = 'analyst', payload: object = { finding_id: finding }) => app.inject({ method: 'POST', url: `/api/v1/opportunities/${id}/fix/pull-request?project=${project}`, headers: headers[as], payload });
const turn = (on: boolean, as: keyof typeof headers = 'admin') => app.inject({ method: 'PUT', url: `/api/v1/connections/projects/${project}`, headers: headers[as], payload: { pull_requests: on } });
const writes = () => api.received.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path.replace(/^\/repos\/org\/shop/, '')}`);

async function analyze(payload: object): Promise<{ project: string; found: Array<{ id: string; tags: string[]; status: string }> }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: headers.admin, payload });
  expect(res.statusCode, res.body).toBe(202);
  await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the analysis to finish');
  const its = res.json().project.id as string;
  return { project: its, found: (await app.inject({ url: `/api/v1/opportunities?limit=200&project=${its}`, headers: headers.admin })).json().data };
}

beforeAll(async () => {
  model = await scriptedModel();
  git = await startGitServer({ 'package.json': JSON.stringify({ name: 'shop', private: true, main: 'src/index.ts', dependencies: { express: '^5.1.0', pg: '^8.16.0' } }), 'README.md': '# Shop\n', 'src/index.ts': SOURCE }, undefined, 'org/shop.git');
  api = await startTeamSystem('github', git.repository);
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const analyzed = await analyze({ gitUrl: git.url });
  project = analyzed.project;
  id = analyzed.found.find((o) => o.tags[0] === 'security.sql-built-from-input')!.id;
  finding = (await page()).cases[0].finding_id;
  model.says({ text: JSON.stringify({ look: [], says: SAYS, leaves: ['Run the tests of the orders page.'], edits: [{ file: 'src/index.ts', from: 6, to: 6, text: BOUND }] }) });
  await app.inject({ method: 'POST', url: `/api/v1/opportunities/${id}/fix?project=${project}`, headers: headers.analyst });
  await eventually(async () => { const [its] = (await page()).fixes.asked; return its?.state === 'written' ? its : undefined; }, 'the fix to be written', 60_000);
  await app.inject({ method: 'PUT', url: '/api/v1/connections/accounts', headers: headers.admin, payload: { system: 'github', host: git.host, token: 'ghp_pull-request-test-token', api_url: api.url } });
}, 90_000);

afterAll(async () => {
  await app.close();
  expect(api.wrong).toEqual([]); // nothing was asked that GitHub does not describe
  await git.close();
  await model.close();
  api.close();
});

/** The kept fix as it was written, put back after each test: nothing one of them opened is seen by the next. */
let kept: unknown;
beforeEach(async () => { kept ??= await store.get('fixes', `${project}:${finding}`); api.received.length = 0; });
afterEach(async () => {
  await store.set('fixes', `${project}:${finding}`, kept);
  Object.assign(api.refuse, { status: null, answer: undefined, of: undefined });
  api.publicPlaces.clear();
});

describe('a proven fix opened as a pull request', () => {
  it('waits for an admin to turn it on for the project, and says so', async () => {
    expect((await page()).fixes.pull_requests).toEqual({ repository: 'org/shop', calls: 'pull request', refused: 'Pull requests are not turned on for shop: an admin does it under Integrations, Issues and pull requests.', code: 'PULL_REQUESTS_OFF' });
    expect((await press()).json()).toMatchObject({ statusCode: 409, code: 'PULL_REQUESTS_OFF' });
    expect((await turn(true, 'analyst')).statusCode).toBe(403);
    // A token that cannot reach them is told of now, and not when somebody presses
    Object.assign(api.refuse, { status: 404, of: /^GET .*\/pulls$/ });
    expect((await turn(true)).json()).toMatchObject({ statusCode: 422, code: 'CONNECTION_REFUSED', message: expect.stringContaining("the token cannot reach the pull requests of org/shop (it needs the permissions Contents and Pull requests (read and write) on that repository)") });
    api.refuse.status = null;
    expect((await turn(true)).json().data).toMatchObject({ repository: { name: 'org/shop' }, issues: { on: false }, pull_requests: { on: true, by: 'pull-admin' } });
    expect((await page()).fixes.pull_requests).toEqual({ repository: 'org/shop', calls: 'pull request', refused: null, code: null });
    expect(writes()).toEqual([]);
  });

  it('is what was proven, on a branch of its own that starts from the commit it was proven on', async () => {
    expect((await page()).status).toBe('proposed');
    expect((await press('viewer')).statusCode).toBe(403);
    const main = inRepository('rev-parse', 'main').trim();
    // Pressed twice at once, one is opened
    const [one, two] = await Promise.all([press(), press()]);
    expect([one!.statusCode, two!.statusCode].sort(), one!.body).toEqual([200, 201]);
    const { pull_request: opened, fix } = one!.json().data;
    expect(two!.json().data.pull_request).toEqual(opened);
    expect(opened).toMatchObject({ url: `https://tracker.example.test/org/shop/pull/${opened.label.slice(1)}`, into: 'main', opened_by: 'pull-analyst' });
    expect(opened.branch).toMatch(new RegExp(`^${PRODUCT.id}/sql-built-from-input-[\\w-]{8}$`));
    // Its branch is pushed by git, as anybody's is; the API is asked for the pull request alone
    expect(writes()).toEqual(['POST /pulls']);
    expect(inRepository('log', '-1', '--format=%an <%ae>', opened.branch).trim()).toMatch(/^octo <7\+octo@users\.noreply\.127\.0\.0\.1:\d+>$/);

    expect(inRepository('rev-parse', `${opened.branch}^`).trim()).toBe(main);
    expect(inRepository('show', `${opened.branch}:src/index.ts`)).toBe(SOURCE.split('\n').with(5, BOUND).join('\n'));
    expect(inRepository('diff', '--name-only', `main..${opened.branch}`).trim()).toBe('src/index.ts');
    expect(inRepository('rev-parse', 'main').trim()).toBe(main);

    const asked = api.received.find((r) => r.method === 'POST' && r.path.endsWith('/pulls'))!.body as { title: string; body: string; head: string; base: string };
    expect(asked).toMatchObject({ title: 'Fix: SQL built from request input (src/index.ts)', head: opened.branch, base: 'main' });
    for (const part of [fix.commit.slice(0, 10), '`security.sql-built-from-input` no longer finds this', 'Nothing of the project was run', '- Run the tests of the orders page.', `/org/shop/blob/${main}/src/index.ts#L6`, 'language model (scripted)']) expect(asked.body).toContain(part);
    // The model's words call nobody and close nothing
    for (const text of [asked.body, inRepository('log', '-1', '--format=%B', opened.branch)]) {
      expect(text).toContain('Binds the name');
      expect(text).not.toMatch(/@octocat|#7|https:\/\/example/);
    }

    // It takes the opportunity on, and is read on its page; pressed again it is the same one
    expect(await page()).toMatchObject({ status: 'accepted', fixes: { asked: [{ pull_request: opened }] } });
    expect((await press()).statusCode).toBe(200);
    expect(writes()).toHaveLength(1);

    // What GitHub would merge is analyzed as any branch: the rule no longer finds it
    const { found } = await analyze({ gitUrl: git.url, branch: opened.branch });
    expect(found.some((o) => o.tags[0] === 'security.sql-built-from-input' && o.status !== 'validated')).toBe(false);
    await analyze({ gitUrl: git.url, branch: 'main' });
  }, 60_000);

  it('takes another name where its branch is taken, and leaves no branch behind when it is refused', async () => {
    const branches = (): string[] => inRepository('for-each-ref', '--format=%(refname:short)', 'refs/heads').trim().split('\n');
    const before = branches();
    Object.assign(api.refuse, { status: 422, answer: { message: 'Validation Failed', errors: [{ message: 'A pull request already exists' }] }, of: /^POST .*\/pulls$/ });
    const refused = await press();
    expect(refused.json()).toMatchObject({ statusCode: 422, code: 'CONNECTION_REFUSED', message: expect.stringContaining('(Validation Failed; A pull request already exists)') });
    expect(branches()).toEqual(before);
    expect((await page()).fixes.asked[0].pull_request).toBeNull();
    api.refuse.status = null;
    expect((await press()).json().data.pull_request.branch).toMatch(/-2$/);
  });

  it('is not opened where everyone would read of a weakness before the fix is out', async () => {
    api.publicPlaces.add('org/shop');
    expect((await press()).json()).toMatchObject({ statusCode: 409, code: 'PUBLIC_REPOSITORY', message: expect.stringContaining('org/shop is public') });
    expect(writes()).toEqual([]);
  });

  it('starts from the commit it was proven on though the branch has moved since', async () => {
    const proven = inRepository('rev-parse', 'main').trim();
    await git.commit({ 'README.md': '# Shop\n\nOpen every day.\n' }, 'opening hours');
    const { branch } = (await press()).json().data.pull_request;
    expect(inRepository('rev-parse', `${branch}^`).trim()).toBe(proven);
    expect(inRepository('rev-parse', 'main').trim()).not.toBe(proven);
  });

  it('is a merge request where the host is a GitLab, and a token that may not push is told of', async () => {
    const gitlab = await startTeamSystem('gitlab', git.repository);
    try {
      // The same host, connected as what it is: the token of the other kind goes
      await app.inject({ method: 'PUT', url: '/api/v1/connections/accounts', headers: headers.admin, payload: { system: 'gitlab', host: git.host, token: 'glpat-test-token', api_url: gitlab.url } });
      expect((await app.inject({ url: '/api/v1/connections', headers: headers.admin })).json().data.accounts).toMatchObject([{ system: 'gitlab', acts_as: 'tanuki' }]);
      expect((await page()).fixes.pull_requests).toEqual({ repository: 'org/shop', calls: 'merge request', refused: null, code: null });
      const { pull_request: opened } = (await press()).json().data;
      expect(opened).toMatchObject({ label: '!1', url: 'https://tracker.example.test/org/shop/-/merge_requests/1', into: 'main' });
      expect(gitlab.reviews[0]).toMatchObject({ from: opened.branch, into: 'main', title: 'Fix: SQL built from request input (src/index.ts)' });
      expect(gitlab.reviews[0]!.text).toContain(`https://${git.host}/org/shop/-/blob/`);
      expect(inRepository('log', '-1', '--format=%an <%ae>', opened.branch).trim()).toBe('tanuki <tanuki@example.test>');
      expect(gitlab.wrong).toEqual([]);
      await store.set('fixes', `${project}:${finding}`, kept);
      inRepository('config', 'http.receivepack', 'false');
      const refused = (await press()).json();
      expect(refused).toMatchObject({ statusCode: 422, code: 'CONNECTION_REFUSED', message: expect.stringContaining('the token needs the scopes api and write_repository') });
      expect(JSON.stringify(refused)).not.toContain('glpat-test-token');
    } finally {
      inRepository('config', 'http.receivepack', 'true');
      gitlab.close();
      await app.inject({ method: 'PUT', url: '/api/v1/connections/accounts', headers: headers.admin, payload: { system: 'github', host: git.host, token: 'ghp_pull-request-test-token', api_url: api.url } });
    }
  });

  it('is only of a fix that was proven, whole and still there', async () => {
    const [{ fix }] = (await page()).fixes.asked;
    const keep = (over: object) => store.set('fixes', `${project}:${finding}`, { ...(kept as object), fix: { ...fix, ...over } });
    await keep({ proven: false });
    expect((await press()).json()).toMatchObject({ statusCode: 409, code: 'NOT_PROVEN' });
    await keep({ applies: false });
    expect((await press()).json()).toMatchObject({ statusCode: 409, code: 'REDACTED' });
    expect((await press('analyst', { finding_id: 'of-nothing' })).json()).toMatchObject({ statusCode: 404, code: 'UNKNOWN_FIX' });
    await turn(false);
    expect((await page()).fixes.pull_requests).toMatchObject({ code: 'PULL_REQUESTS_OFF' });
    expect(writes()).toEqual([]);
  });
});

describe('a model\'s words in another system', () => {
  it('are text: nobody is called, nothing is closed and nothing is loaded', () => {
    expect(asText('Uses `req.query` as before, 3 < 4 # not a number').replaceAll('\u200b', '')).toBe('Uses `req.query` as before, 3 < 4 # not a number');
    for (const live of ['@octocat', 'fixes #12', 'closes GH-12', 'closes other/repo#12', 'fixes https://github.com/a/b/issues/1', '<img src=x>', '/close', 'Done.\n/assign @me', 'see !12']) expect(asText(live), live).toContain('\u200b');
    expect(asText('Binds the name.')).toBe('Binds the name.');
  });
});
