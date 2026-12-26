/**
 * Opportunities tracked as issues, end to end on the real server: a real git
 * server holds the repository, and a GitHub issues API (the only thing
 * replaced: the network boundary) records what the server asks of it. An
 * opportunity taken on opens an issue; the analysis that verifies its fix
 * comments and closes it; a regression reopens it; the token is never
 * returned, and a refusal says what to do.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';

process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server and the issues API listen on 127.0.0.1

import { createServer as createHttpServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { flushEventDispatch } from '../deliveries/dispatch.js';
import { onServerEvent, type WSEvent } from '../events/bus.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const TOKEN = 'ghp_issue-tracking-test-token';

interface Received { method: string; path: string; body: Record<string, unknown> | null; authorization: string | undefined }

/** A GitHub issues API: creates issues, takes comments and state changes, and records every request. */
function startIssuesApi(): Promise<{ url: string; received: Received[]; refuse: { status: number | null }; publicRepos: Set<string>; close: () => void }> {
  const received: Received[] = [];
  const refuse = { status: null as number | null };
  const publicRepos = new Set<string>();
  let next = 1;
  const server: Server = createHttpServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => { raw += c.toString(); });
    req.on('end', () => {
      const path = req.url ?? '/';
      received.push({ method: req.method ?? 'GET', path, body: raw ? JSON.parse(raw) : null, authorization: req.headers.authorization });
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (refuse.status) return json(refuse.status, { message: 'Resource not accessible by personal access token' });
      const repository = /^\/repos\/([^/]+\/[^/]+)$/.exec(path)?.[1];
      if (req.method === 'GET' && repository) {
        const visible = publicRepos.has(repository);
        return json(200, { full_name: repository, private: !visible, visibility: visible ? 'public' : 'private' });
      }
      if (req.method === 'POST' && /\/issues$/.test(path)) {
        const number = next++;
        return json(201, { number, html_url: `https://tracker.example.test/org/app/issues/${number}` });
      }
      return json(req.method === 'POST' ? 201 : 200, req.method === 'GET' ? [] : {});
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received, refuse, publicRepos, close: () => server.close() });
  }));
}

let app: FastifyInstance;
let git: GitServer;
let other: GitServer;
let certificates: string;
let api: Awaited<ReturnType<typeof startIssuesApi>>;
const admin = (await signIn('admin', 'issues-admin')).headers;
const analyst = (await signIn('analyst', 'issues-analyst')).headers;

async function idle(): Promise<void> {
  await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'an analysis running or queued');
  await flushEventDispatch();
}

async function analyze(url = git.url): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: url } });
  expect(res.statusCode, res.body).toBe(202);
  await idle();
  return (res.json() as { project: { id: string } }).project.id;
}

async function setStatus(projectId: string, id: string, status: string, reason?: string): Promise<void> {
  const res = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${projectId}`, headers: admin, payload: { status, ...(reason ? { reason } : {}) } });
  expect(res.statusCode, res.body).toBe(200);
  await flushEventDispatch();
}

async function track(projectId: string, enabled: boolean) {
  return app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled } });
}

async function randomToken(projectId: string) {
  const list = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Array<{ id: string; tags: string[] }>;
  return list.find((o) => o.tags.includes('security.insecure-random-token'));
}

const detail = async (projectId: string, id: string) =>
  (await app.inject({ method: 'GET', url: `/api/v1/opportunities/${id}?project=${projectId}`, headers: admin })).json().data as { status: string; issue: { number: number; url: string; state: string } | null };

beforeAll(async () => {
  git = await startGitServer({
    'src/index.ts': 'export const token = Math.random().toString(36);\n',
    'package.json': JSON.stringify({ name: 'tracked-app', private: true, dependencies: {} }),
  }, undefined, 'org/app.git');
  const firstCa = process.env['GIT_SSL_CAINFO']!;
  other = await startGitServer({ 'src/index.ts': 'export const token = Math.random().toString(36);\n', 'package.json': JSON.stringify({ name: 'other-app', private: true }) }, undefined, 'org/other.git');
  // Each git server trusts its own throwaway certificate: clone from both with both
  certificates = await mkdtemp(join(tmpdir(), 'recurrsive-ca-'));
  const bundle = join(certificates, 'ca.pem');
  await writeFile(bundle, (await readFile(firstCa, 'utf8')) + (await readFile(process.env['GIT_SSL_CAINFO']!, 'utf8')));
  process.env['GIT_SSL_CAINFO'] = bundle;
  api = await startIssuesApi();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await git.close();
  await other.close();
  api.close();
  await rm(certificates, { recursive: true, force: true });
});

describe('opportunities tracked as issues', () => {
  it('is an admin\'s to set up, refuses a project that is not on a GitHub host, and never returns the token', async () => {
    const projectId = await analyze();
    expect((await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/hosts/${git.host}`, headers: analyst, payload: { token: TOKEN } })).statusCode).toBe(403);
    // Without a token for its host, tracking cannot start, and says what to do
    const noToken = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: true } });
    expect(noToken.statusCode).toBe(409);
    expect(noToken.json().code).toBe('NO_TOKEN');
    expect(noToken.json().message).toBe(`No token for ${git.host}: an admin saves one in the dashboard under Integrations, Issue tracking.`);

    const saved = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/hosts/${git.host}`, headers: admin, payload: { token: TOKEN, api_url: api.url } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.body).not.toContain(TOKEN);
    // A token the tracker refuses: tracking does not start, and the reason is the tracker's
    api.refuse.status = 404;
    const refused = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: true } });
    // What the tracker refused is a 422 like a failed clone: a proxy in front of the server answers a 502 with its own page
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({ code: 'TRACKER_REFUSED' });
    expect(refused.json().message).toContain("the token cannot reach org/app's issues (it needs Issues: read and write on that repository)");
    // A tracker that cannot be reached says so, with where it was asked
    const closed = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/hosts/${git.host}`, headers: admin, payload: { token: TOKEN, api_url: 'http://127.0.0.1:9' } });
    expect(closed.statusCode).toBe(200);
    const unreachable = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: true } });
    expect(unreachable.statusCode).toBe(422);
    expect(unreachable.json()).toMatchObject({ code: 'TRACKER_UNREACHABLE' });
    expect(unreachable.json().message).toMatch(/^127\.0\.0\.1:\d+'s API \(http:\/\/127\.0\.0\.1:9\) could not be reached: /);
    await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/hosts/${git.host}`, headers: admin, payload: { token: TOKEN, api_url: api.url } });
    api.refuse.status = null;

    const listed = await app.inject({ method: 'GET', url: '/api/v1/connections/issues', headers: admin });
    expect(listed.body).not.toContain(TOKEN);
    expect(listed.json().data).toMatchObject({
      hosts: [{ host: git.host, api_url: api.url }],
      projects: [{ project_id: projectId, repository: 'org/app', host: git.host, tracked: false, last_error: null, to_open: 0, to_close: 0, open_issues: 0, closed_issues: 0 }],
    });
    expect(api.received.every((r) => r.authorization === `Bearer ${TOKEN}`)).toBe(true);
  }, 60_000);

  it('opens an issue when an opportunity is taken on, closes it with the evidence when the next analysis verifies the fix, and reopens it on a regression', async () => {
    const projectId = await analyze();
    const on = await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: true } });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().data).toMatchObject({ enabled: true, repository: 'org/app', host: git.host });

    const opportunity = (await randomToken(projectId))!;
    api.received.length = 0;
    const heard: WSEvent[] = [];
    const stop = onServerEvent((e) => heard.push(e));
    const taken = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'accepted' } });
    expect(taken.statusCode, taken.body).toBe(200);
    await flushEventDispatch();
    stop();
    // Open pages learn the issue exists the way they learn of a decision
    expect(heard.find((e) => e.type === 'opportunity:issue')).toMatchObject({ project: { id: projectId }, data: { id: opportunity.id, issue: { number: 1, state: 'open' } } });
    const created = api.received.find((r) => r.method === 'POST' && r.path === '/repos/org/app/issues');
    expect(created?.body?.['title']).toMatch(/random/i);
    expect(String(created?.body?.['body'])).toContain(`](https://${git.host}/org/app/blob/`);
    expect(String(created?.body?.['body'])).toContain('src/index.ts:1');
    expect(String(created?.body?.['body'])).toContain('**Check yourself**: End the tokens that were given out before');
    expect(String(created?.body?.['body'])).toContain('It is closed when an analysis verifies the fix');
    expect((await detail(projectId, opportunity.id)).issue).toMatchObject({ number: 1, state: 'open', url: 'https://tracker.example.test/org/app/issues/1' });
    // Worked on: still one issue
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'in_progress' } });
    await flushEventDispatch();
    expect(api.received.filter((r) => r.method === 'POST' && r.path === '/repos/org/app/issues')).toHaveLength(1);

    // The fix lands, and the next analysis verifies it: the issue says so and is closed as completed
    await git.commit({ 'src/index.ts': "import { randomBytes } from 'node:crypto';\nexport const token = randomBytes(16).toString('hex');\n" }, 'use a secure random token');
    api.received.length = 0;
    await analyze();
    const verified = api.received.find((r) => r.method === 'POST' && r.path === '/repos/org/app/issues/1/comments');
    expect(String(verified?.body?.['body'])).toMatch(/^Verified \(analysis of [0-9a-f]{10}\): 1 → 0 occurrences\. The rule no longer finds it\.\n\n\*\*Check yourself\*\*: End the tokens that were given out before: [^\n]+$/);
    expect(api.received.find((r) => r.method === 'PATCH')?.body).toEqual({ state: 'closed', state_reason: 'completed' });
    expect((await detail(projectId, opportunity.id))).toMatchObject({ status: 'validated', issue: { state: 'closed' } });

    // It comes back: the issue is reopened, with the counts
    await git.commit({ 'src/index.ts': 'export const token = Math.random().toString(36);\n' }, 'back to Math.random');
    api.received.length = 0;
    await analyze();
    expect(String(api.received.find((r) => r.method === 'POST' && r.path.endsWith('/comments'))?.body?.['body'])).toMatch(/^Regressed \(analysis of [0-9a-f]{10}\): 0 → 1 occurrence\. The rule finds it again\.$/);
    expect(api.received.find((r) => r.method === 'PATCH')?.body).toEqual({ state: 'open', state_reason: 'reopened' });

    // More of it is written: the issue is told, with the counts, and stays as it is
    await git.commit({ 'src/session.ts': 'export const sessionToken = Math.random().toString(36);\n' }, 'a session token');
    api.received.length = 0;
    await analyze();
    expect(String(api.received.find((r) => r.method === 'POST' && r.path.endsWith('/comments'))?.body?.['body'])).toMatch(/^More occurrences \(analysis of [0-9a-f]{10}\): 1 → 2 occurrences\.$/);
    expect(api.received.filter((r) => r.method === 'PATCH')).toEqual([]);
  }, 120_000);

  it('closes the issue as not planned when the opportunity is set aside, and keeps a failed call on the project with why', async () => {
    const projectId = await analyze();
    const opportunity = (await randomToken(projectId))!;
    api.received.length = 0;
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'rejected', reason: 'generated in tests only' } });
    await flushEventDispatch();
    expect(String(api.received.find((r) => r.path.endsWith('/comments'))?.body?.['body'])).toBe('Set aside in Recurrsive (rejected): generated in tests only.');
    expect(api.received.find((r) => r.method === 'PATCH')?.body).toEqual({ state: 'closed', state_reason: 'not_planned' });

    // Reopened and taken on again while the tracker refuses: the decision stands in Recurrsive, and Settings says what went wrong
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'proposed' } });
    api.refuse.status = 401;
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'accepted' } });
    await flushEventDispatch();
    api.refuse.status = null;
    expect((await detail(projectId, opportunity.id)).status).toBe('accepted');
    const listed = (await app.inject({ method: 'GET', url: '/api/v1/connections/issues', headers: admin })).json().data;
    expect(listed.projects[0].last_error.message).toContain('the token was refused (expired or revoked?)');

    // Turned off: nothing more is asked of the tracker
    await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: false } });
    api.received.length = 0;
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status: 'rejected', reason: 'again' } });
    await flushEventDispatch();
    expect(api.received).toEqual([]);
  }, 120_000);

  it('closes the issue a decision opened when the decision is undone, and opens it again when undoing brings the decision back', async () => {
    const projectId = await analyze();
    await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: true } });
    const opportunity = (await randomToken(projectId))!;
    const act = async (path: string, payload: Record<string, unknown>) => {
      api.received.length = 0;
      const res = await app.inject({ method: 'POST', url: `/api/v1/opportunities/decisions${path}?project=${projectId}`, headers: admin, payload: { ids: [opportunity.id], ...payload } });
      expect(res.json().data.refused).toEqual([]);
      await flushEventDispatch();
      return { status: (await detail(projectId, opportunity.id)).status, issue: api.received.find((r) => r.method === 'PATCH')?.body, said: api.received.find((r) => r.path.endsWith('/comments'))?.body?.['body'] };
    };
    if (opportunity.status !== 'proposed') await act('', { status: 'proposed' });
    await act('', { status: 'accepted' });
    expect(await act('/undo', {})).toEqual({ status: 'proposed', issue: { state: 'closed', state_reason: 'not_planned' }, said: 'The decision to take it on was undone in Recurrsive.' });
    await act('', { status: 'accepted' });
    await act('', { status: 'rejected', false_positive: false });
    expect(await act('/undo', {})).toMatchObject({ status: 'accepted', issue: { state: 'open', state_reason: 'reopened' } });
    await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/projects/${projectId}`, headers: admin, payload: { enabled: false } });
  }, 120_000);

  it('turned on, brings the tracker to the record by the same rule: what was decided while it was off is said there, once', async () => {
    const projectId = await analyze(other.url);
    expect((await app.inject({ method: 'PUT', url: `/api/v1/connections/issues/hosts/${other.host}`, headers: admin, payload: { token: TOKEN, api_url: api.url } })).statusCode).toBe(200);
    const opportunity = (await randomToken(projectId))!;
    const row = async () => ((await app.inject({ method: 'GET', url: '/api/v1/connections/issues', headers: admin })).json().data.projects as Array<Record<string, unknown>>).find((p) => p['project_id'] === projectId)!;
    const sent = (method: string, end: string) => api.received.filter((r) => r.method === method && r.path.startsWith('/repos/org/other/') && r.path.endsWith(end));

    // Taken on before tracking: nothing is sent, and the page says what turning it on would do
    api.received.length = 0;
    await setStatus(projectId, opportunity.id, 'accepted');
    expect(api.received).toEqual([]);
    // A security opportunity, and the repository's visibility not read yet: it is not counted as one to open
    expect(await row()).toMatchObject({ repository: 'org/other', tracked: false, public: null, to_open: 0, to_close: 0, withheld: 1 });

    // A public repository: a security finding is not published as an issue anyone can read before the fix
    api.publicRepos.add('org/other');
    api.received.length = 0;
    expect((await track(projectId, true)).json().data).toMatchObject({ enabled: true, changed: 0, error: null });
    expect(sent('POST', '/issues')).toEqual([]);
    expect(await row()).toMatchObject({ tracked: true, public: true, to_open: 0, withheld: 1, open_issues: 0 });
    await setStatus(projectId, opportunity.id, 'in_progress');
    expect(sent('POST', '/issues')).toEqual([]);
    expect((await detail(projectId, opportunity.id)).issue).toBeNull();
    await track(projectId, false);
    // Made private: turned on again, its visibility is read again and the issue is opened
    api.publicRepos.delete('org/other');
    expect(await row()).toMatchObject({ tracked: false, public: null, withheld: 1 });

    // The tracker cannot be reached: tracking does not start
    api.refuse.status = 500;
    expect((await track(projectId, true)).statusCode).toBe(422);
    api.refuse.status = null;
    expect(await row()).toMatchObject({ tracked: false, withheld: 1 });

    const on = await track(projectId, true);
    expect(on.json().data).toMatchObject({ enabled: true, repository: 'org/other', changed: 1, error: null });
    expect(sent('POST', '/issues')).toHaveLength(1);
    expect(await row()).toMatchObject({ tracked: true, public: false, to_open: 0, withheld: 0, open_issues: 1, last_error: null });
    expect((await detail(projectId, opportunity.id)).issue).toMatchObject({ state: 'open', updated_at: expect.any(String) });
    // Turned on again: nothing is opened twice
    expect((await track(projectId, true)).json().data).toMatchObject({ changed: 0 });
    expect(sent('POST', '/issues')).toHaveLength(1);

    // Set aside while tracking is off: turned on, the issue is closed as not planned
    await track(projectId, false);
    await setStatus(projectId, opportunity.id, 'rejected', 'generated in tests only');
    expect(await row()).toMatchObject({ to_open: 0, to_close: 1 });
    api.received.length = 0;
    expect((await track(projectId, true)).json().data).toMatchObject({ changed: 1 });
    expect(sent('PATCH', '')[0]?.body).toEqual({ state: 'closed', state_reason: 'not_planned' });
    expect(await row()).toMatchObject({ to_close: 0, open_issues: 0, closed_issues: 1 });

    // Two status changes whose deliveries run together (nothing waited for between them): the issue is reopened once
    await setStatus(projectId, opportunity.id, 'proposed');
    api.received.length = 0;
    const changes = [];
    for (const status of ['accepted', 'in_progress']) {
      changes.push(await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${opportunity.id}?project=${projectId}`, headers: admin, payload: { status } }));
    }
    expect(changes.map((r) => r.statusCode)).toEqual([200, 200]);
    await flushEventDispatch();
    expect(sent('PATCH', '').map((r) => r.body)).toEqual([{ state: 'open', state_reason: 'reopened' }]);
    expect(sent('POST', '/issues')).toEqual([]);

    // A failure is kept on the project, and the next call that works clears it
    api.refuse.status = 401;
    await setStatus(projectId, opportunity.id, 'rejected', 'not here');
    api.refuse.status = null;
    expect(((await row())['last_error'] as { message: string }).message).toContain('the token was refused');
    expect(await row()).toMatchObject({ to_close: 1 });
    expect((await track(projectId, true)).json().data).toMatchObject({ changed: 1, error: null });
    expect(await row()).toMatchObject({ last_error: null, to_close: 0, closed_issues: 1 });
  }, 120_000);
});
