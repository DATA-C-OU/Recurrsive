// @vitest-environment node
/**
 * The dashboard reads what the server answers: every function of the
 * dashboard's API client (src/lib/api) is called against the real the product
 * server, in this process, after it analyzed a sample app twice and the
 * workspace was set up as a team uses it, and each answer is checked against
 * the type the function says it returns, read by the TypeScript compiler
 * (./shape.ts). The client's `data as T` is where a page and the server drift
 * apart; this is where it is caught, before a page shows `undefined`.
 *
 * Only the transport is replaced: the dashboard's own `fetch` calls go to the
 * server through Fastify's `inject` with an admin's session, as the
 * dashboard's proxy sends them. A function not called here is listed with why,
 * so a new one is either checked or says why it cannot be.
 */

import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from '#server';
import { issueSessionToken } from '#server/dist/middleware/auth.js';
import { generateApiKey } from '#server/dist/middleware/api-keys.js';
import { createUser as createAccount } from '#server/dist/middleware/users.js';
import { store } from '#server/dist/store.js';
import * as api from '@/lib/api';
import { auditLine, auditSentence } from '@/lib/audit';
import { setProjectScope } from '@/lib/project-selection';
import { scriptedModel } from '../../../../server/src/__tests__/helpers/scripted-model';
import { startTeamSystem } from '../../../../server/src/__tests__/helpers/team-system';
import { networkFetch } from '../network';
import { dashboardProgram, mismatches, resolvedTypes, type Mismatch } from './shape';
import type ts from 'typescript';
import { PRODUCT } from '@/lib/product';

const ROOT = resolve(__dirname, '../../..');
const ENTRY = join(ROOT, 'src/lib/api/index.ts');
const FIXTURE = resolve(ROOT, '../../packages/engine/src/__tests__/fixtures/sample-app');
const PASSWORD = 'A-long-enough-passw0rd!';
const ENV = ['JWT_SECRET', PRODUCT.setting('ALLOWED_PATHS'), 'OUTBOUND_ALLOWED_HOSTS', 'OUTBOUND_ALLOW_PRIVATE', 'BACKUP_DIR', 'PUBLIC_URL', 'DASHBOARD_URL'];

/** Functions of the client that are not a call to the server, or that this scenario cannot make, and why. */
const NOT_CALLED: Record<string, string> = {
  apiFetch: 'the transport every function below goes through',
  apiFetchPage: 'the transport every function below goes through',
  errorMessage: 'formats an error; no request',
  evidenceCommits: 'reads evidence already fetched; no request',
  ruleOf: 'reads an opportunity already fetched; no request',
  reportUrl: 'builds a link the browser downloads; no JSON is read',
  graphExportUrl: 'builds a link the browser downloads; the route is checked in the server\'s graph-limits tests',
  acceptLink: 'goes to the dashboard\'s own /api/auth/link, which keeps the session in a cookie; the server\'s part is checked in its links test',
};

type Api = typeof api;
type Called = { [K in keyof Api]?: unknown };

let saved: Record<string, string | undefined>;
let app: Awaited<ReturnType<typeof createServer>>;
let token: string;
let dir: string;
let receiver: HttpServer;
let receiverUrl: string;
let model: Awaited<ReturnType<typeof scriptedModel>>;
const answers: Called = {};
const realFetch = globalThis.fetch;
let compiled: ts.Program | null = null;
/** The dashboard's sources, compiled once for the file: building a program is the slow part. */
const program = (): ts.Program => (compiled ??= dashboardProgram(ROOT, ENTRY));

/** Call a client function and keep what it resolved to, under its name. */
async function call<K extends keyof Api>(name: K, ...args: Api[K] extends (...a: infer A) => unknown ? A : never): Promise<Awaited<Api[K] extends (...a: never[]) => infer R ? R : never>> {
  const fn = api[name] as unknown as (...a: unknown[]) => Promise<unknown>;
  const value = await fn(...args);
  answers[name] = value;
  return value as Awaited<Api[K] extends (...a: never[]) => infer R ? R : never>;
}

async function analysisDone(): Promise<void> {
  for (let i = 0; i < 600; i++) {
    const status = await api.getAnalysisStatus();
    if (status.phase === 'complete' && !status.running) return;
    if (status.phase === 'error') throw new Error(status.error ?? 'analysis failed');
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the analysis did not finish');
}

/** A self-signed certificate, as an identity provider's signing certificate. */
async function certificate(): Promise<string> {
  const holder = await mkdtemp(join(tmpdir(), 'idp-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=idp.example.test',
    '-keyout', join(holder, 'key.pem'), '-out', join(holder, 'cert.pem')], { stdio: 'pipe' });
  const pem = await readFile(join(holder, 'cert.pem'), 'utf8');
  await rm(holder, { recursive: true, force: true });
  return pem;
}

beforeAll(async () => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  process.env['JWT_SECRET'] = randomBytes(32).toString('hex');

  dir = await mkdtemp(join(tmpdir(), 'contract-'));
  await cp(FIXTURE, dir, { recursive: true });
  const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'seed'], { cwd: dir, env: gitEnv });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = dir;
  process.env['BACKUP_DIR'] = join(dir, 'backups'); // not beside the store: a test leaves nothing in the repository

  // What the server calls out to: webhooks, a Prometheus endpoint
  receiver = createHttpServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url === '/metrics') res.writeHead(200, { 'content-type': 'text/plain' }).end('up 1\nhttp_requests_total{code="500"} 3\n');
      else res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', () => r()));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
  process.env['OUTBOUND_ALLOWED_HOSTS'] = '127.0.0.1';
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true';
  process.env['PUBLIC_URL'] = 'https://api.example.test';
  process.env['DASHBOARD_URL'] = 'https://app.example.test';

  model = await scriptedModel({ isChosenHere: false });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const admin = await createAccount({ username: 'contract-admin', email: 'contract-admin@example.com', password: PASSWORD, role: 'admin' });
  token = (await issueSessionToken({ id: admin.id, role: 'admin', username: admin.username }, undefined, 'password')).token;

  // The dashboard's requests, as its proxy forwards them: the session as a bearer token
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    // The server is in this process too: what it asks of its model goes over the network
    if (/^https?:/.test(String(input))) return networkFetch(input, init);
    const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${token}` };
    const res = await app.inject({
      method: (init.method ?? 'GET') as 'GET',
      url: String(input),
      headers,
      ...(typeof init.body === 'string' ? { payload: init.body } : {}),
    });
    const answer = new Headers();
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) answer.set(k, Array.isArray(v) ? v.join(', ') : String(v));
    return new Response(res.statusCode === 204 || res.body === '' ? null : res.body, { status: res.statusCode, headers: answer });
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  setProjectScope(null);
  await app?.close();
  await model?.close();
  await new Promise<void>((r) => (receiver ? receiver.close(() => r()) : r()));
  await rm(dir, { recursive: true, force: true });
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('the dashboard\'s API client against the real server', () => {
  it('runs a team\'s workspace and project through every function', async () => {
    // ── Before anything is analyzed ──────────────────────────────────────
    await call('getSetupStatus');
    await call('getMe');
    await call('getServerHealth');

    // ── Two analyses, the second verifying an accepted fix ───────────────
    const started = await call('triggerAnalysis', { path: dir });
    await analysisDone();
    const slug = started.project.slug;
    setProjectScope(slug);
    const first = await api.getOpportunities({ limit: 200 });
    const target = first.data.find((o) => o.tags.includes('security.insecure-random-token'))!;
    expect(target).toBeDefined();
    for (const status of ['accepted', 'in_progress', 'implemented'] as const) await call('updateOpportunityStatus', target.id, status, 'replacing Math.random() tokens');
    const server = join(dir, 'src/server.ts');
    await writeFile(server, (await readFile(server, 'utf8')).replace('export const token = Math.random().toString(36);', 'export const token = crypto.randomUUID();'));
    // The second is asked for as the Analyze button asks: by the project, which the server analyzes where it is
    setProjectScope(null);
    // With a directory the server may not read, which is refused and keeps the other back from nothing
    const { asked: [again], refused } = await call('triggerAnalyses', [{ path: '/nowhere' }, { project: started.project.id }]);
    expect(again!.project).toEqual(started.project);
    expect(refused.map((r) => r.request)).toEqual([{ path: '/nowhere' }]);
    await analysisDone();
    setProjectScope(slug);

    // ── A project's pages ────────────────────────────────────────────────
    await call('getAnalysisStatus', slug);
    await call('getAnalysisQueue');
    await call('getAnalysisBrief');
    const analyses = await call('getAnalysisHistory');
    const since = await call('compareAnalyses', analyses.at(-1)!.id);
    expect(since.changes).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'fix_verified', metadata: expect.objectContaining({ opportunity_id: target.id, after: 0 }) })]));
    const findings = await call('getFindings', { limit: 50 });
    await call('getFinding', findings.data[0]!.id);
    await call('getFindingsSummary');
    // asked by the listing's own filter: the same shape, of what is listed
    await call('getFindingsSummary', { severity: findings.data[0]!.severity, path: findings.data[0]!.locations[0]?.file });
    await call('getSuppressions');
    const opportunities = await call('getOpportunities', { limit: 50 });
    await call('getOpportunity', target.id);
    await call('getOpportunity', opportunities.data[0]!.id);
    // Decided and taken back: what the two answer is what the list shows
    const open = opportunities.data.find((o) => o.status === 'proposed')!;
    const { changed } = await call('decideOpportunities', [open.id], 'rejected', 'the contract', false);
    expect(changed).toMatchObject([{ id: open.id, status: 'rejected', before_decision: { status: 'proposed' } }]);
    expect((await call('undoDecisions', [open.id])).changed).toMatchObject([{ id: open.id, status: 'proposed' }]);
    await call('getGate');
    await call('getInbox');
    await call('getHealthScore');
    await call('getHealthScoreHistory');
    await call('getPerformanceMetrics');
    await call('getTimelineSnapshots');
    await call('getTimelineTrends');
    await call('getTimelineMonths');
    await call('getTimelineEvents');
    await call('searchAll', 'token');
    await call('getGraphStats');
    await call('getSystemMap');
    await call('getSystemMap', 'src');
    const entities = await call('getGraphEntities', { limit: 20 });
    await call('searchGraphEntities', 'server');
    await call('getEntity', entities.data[0]!.id);
    // Whatever comes first in the graph is held by something: a file by its repository, a function by its file
    await call('getEntityConnections', entities.data[0]!.id, { direction: 'in', limit: 5 });
    await call('setProductionSource', { url: `${receiverUrl}/metrics` });
    await call('readProductionNow');
    await call('getProduction');
    await call('deleteProductionSource');

    // ── The workspace ────────────────────────────────────────────────────
    setProjectScope(null);
    const projects = await call('getProjects');
    const project = projects.find((p) => p.slug === slug)!;
    // Another project, of a part of the same checkout, moved and deleted
    const added = await fetch('/api/v1/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Contract extra', repository: join(dir, 'api') }) });
    const { data: extra } = await added.json() as { data: { id: string } };
    await call('moveProject', extra.id, join(dir, 'src'));
    await call('describeProject', extra.id, { name: 'Renamed', description: 'What it is for' });
    await call('setProjectLookup', extra.id, false);
    await call('setProjectLookup', extra.id, null);
    await call('setModelReads', extra.id, false);
    await call('setExplained', extra.id, false);
    await call('setKeepCurrent', extra.id, false);
    await call('setKeepCurrent', extra.id, null);
    await call('deleteProject', extra.id);

    const schedule = await call('createSchedule', { name: 'Weekly', schedule: '0 9 * * 1', projectId: project.id, formats: ['markdown'] });
    await call('updateSchedule', schedule.id, { name: 'Weekly, early', schedule: '0 6 * * 1', formats: ['markdown', 'html'], reanalyze: false });
    await call('updateSchedule', schedule.id, { status: 'paused' });
    await call('getSchedules');
    await call('runScheduleNow', schedule.id);
    await call('getScheduleHistory');
    await call('deleteSchedule', schedule.id);

    await call('getConfig');
    await call('updateConfig', { enable_reasoning: false });
    const rules = await call('getRules');
    await call('getRule', rules[0]!.id);
    await call('setRuleEnabled', rules[0]!.id, false);
    await api.setRuleEnabled(rules[0]!.id, true);

    const events = await call('getWebhookEventTypes');
    const hook = await call('createWebhook', { url: `${receiverUrl}/hook`, events: [events[0]!.event], secret: 'a-webhook-secret' });
    await call('getWebhookFormats');
    await call('updateWebhook', hook.id, { min_severity: 'low' });
    await call('testWebhook', hook.id);
    await call('getWebhooks');
    await call('getWebhookDeliveries', hook.id);
    await call('deleteWebhook', hook.id);


    // Someone signed in, with a key: what an admin sees of what they can get in with
    const user = await createAccount({ username: 'contract-analyst', email: 'contract-analyst@example.com', password: PASSWORD, role: 'analyst' });
    await issueSessionToken({ id: user.id, role: 'analyst', username: user.username }, undefined, 'password');
    await generateApiKey('theirs', user.id, 'analyst');
    await call('getPeople');
    const access = await call('getAccess', user.id);
    expect([access.sessions.length, access.apiKeys.length]).toEqual([1, 1]);
    await call('signOutEverywhere', user.id);
    await call('updateUser', user.id, { displayName: 'Contract Analyst' });
    const link = await call('createPasswordLink', user.id);
    await call('openLink', link.token);
    await call('deleteUser', user.id);
    const invite = await call('createInvite', 'invited@example.com', 'viewer');
    await call('getInvites');
    await call('revokeInvite', invite.id);

    const key = await call('createApiKey', 'contract key');
    await call('getApiKeys');
    await call('revokeApiKey', key.id);

    // An agent asks, is let in and is ended
    const redirect = 'http://localhost:1/callback';
    const verifier = 'v'.repeat(43);
    const registered = (await app.inject({ method: 'POST', url: '/oauth/register', payload: { client_name: 'An agent', redirect_uris: [redirect] } })).json() as { client_id: string };
    const asks = {
      response_type: 'code', client_id: registered.client_id, redirect_uri: redirect, resource: 'https://app.example.test/mcp',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    };
    await call('getAgentAsking', asks);
    const code = new URL(await call('answerAgent', asks, 'viewer')).searchParams.get('code') ?? '';
    await app.inject({ method: 'POST', url: '/oauth/token', payload: { grant_type: 'authorization_code', code, client_id: asks.client_id, redirect_uri: redirect, code_verifier: verifier } });
    const [agent] = await call('getAgents');
    expect(agent).toMatchObject({ name: 'An agent', role: 'viewer' });
    await call('endAgent', agent!.id);
    await call('getSessions');
    // A second session of the same account, to revoke one and then the others
    await issueSessionToken({ id: (await api.getMe()).id, role: 'admin', username: 'contract-admin' }, undefined, 'password');
    await issueSessionToken({ id: (await api.getMe()).id, role: 'admin', username: 'contract-admin' }, undefined, 'password');
    const sessions = await api.getSessions();
    await call('revokeSession', sessions.find((s) => !s.current)!.id);
    await call('revokeOtherSessions');
    await call('changePassword', PASSWORD, `${PASSWORD}-new`);

    await call('setGitCredential', 'git.example.test', 'a-read-only-token', 'x-access-token');
    await call('getGitCredentials');
    await call('deleteGitCredential', 'git.example.test');
    const jira = await startTeamSystem('jira');
    await call('connectAccount', { system: 'jira', host: 'team.example.test', email: 'ana@example.test', token: 'a-jira-token', api_url: jira.url });
    const [place] = await call('getPlaces', { system: 'jira', host: 'team.example.test' });
    await call('turnOnFor', project.id, { issues_in: { system: place!.system, host: place!.host, at: place!.at } });
    await call('getConnections');
    await api.turnOnFor(project.id, { issues: false });
    await call('disconnectAccount', { system: 'jira', host: 'team.example.test' });
    jira.close();

    const push = await call('rotatePushSecret');
    const delivery = JSON.stringify({ ref: 'refs/heads/main', repository: { clone_url: 'https://github.com/someone/elsewhere.git', html_url: 'https://github.com/someone/elsewhere' } });
    await app.inject({
      method: 'POST', url: '/api/v1/hooks/github', payload: delivery,
      headers: { 'content-type': 'application/json', 'x-github-event': 'push', 'x-github-delivery': 'contract-1', 'x-hub-signature-256': `sha256=${createHmac('sha256', push.secret).update(delivery).digest('hex')}` },
    });
    await call('getPushHook');
    await call('getPushDeliveries');
    await call('disablePushHook');

    const sso = await call('saveSsoProvider', 'contract-idp', { displayName: 'Contract IdP', entityId: 'https://idp.example.test', ssoUrl: 'https://idp.example.test/sso', certificate: await certificate() });
    expect(sso).toBeDefined();
    await call('getSsoProviders');
    await call('getSsoSetup');
    await call('getSsoAddresses', 'contract-idp');
    await call('getSsoSignInProviders');
    await call('deleteSsoProvider', 'contract-idp');

    // The model an admin chooses in the settings, which is asked from there on
    expect((await call('getModel')).in_use).toBeNull();
    const asked = { provider: 'compatible', base_url: model.address, key: 'test-key' };
    const { models } = await call('getModelOffers', asked);
    await call('chooseModel', { ...asked, model: models[0]!.id });
    await call('getModel');

    // Asking in words, with a model that says what it is told to: an answer with a look-up and a card, then one that is stopped
    model.says({ calls: [{ name: 'check_gate', args: { project: project.slug } }, { name: 'start_analysis', args: { project: project.slug } }] }, { text: 'It fails.' });
    await call('getAssistant');
    const told: api.AskEvent[] = [];
    await call('askQuestion', { question: 'Does it pass?' }, (event) => told.push(event));
    expect(told.map((e) => e.is)).toEqual(expect.arrayContaining(['conversation', 'aside', 'step', 'step_done', 'card', 'text', 'done']));
    const conversation = (await call('getConversations')).data[0]!;
    const { messages } = await call('getConversation', conversation.id);
    const [card] = messages.flatMap((m) => (m.by === 'assistant' ? m.cards : []));
    await call('settleCard', conversation.id, card!.id, 'dismiss');
    await call('stopAnswer', conversation.id);
    await call('deleteConversation', conversation.id);

    // A fix of a case, written by the model and proven by the rules: asked for, and read on the opportunity
    setProjectScope(slug);
    const sql = (await api.getOpportunities({ limit: 200 })).data.find((o) => o.tags.includes('security.sql-built-from-input'))!;
    const fault = (await api.getOpportunity(sql.id)).cases[0]!;
    model.says({ text: JSON.stringify({ look: [], says: 'Binds the name.', leaves: ['Try it with a quote.'], edits: [{ file: 'src/server.ts', from: 12, to: 12, text: "  return db.query('select * from users where name = $1', [req.query.name]);" }] }) });
    await call('askForFix', sql.id, fault.finding_id);
    // As long as it is being written: how long that takes is the machine's to say, and this test has its own limit
    while ((await call('getOpportunity', sql.id)).fixes?.asked[0]?.state === 'writing') await new Promise((r) => setTimeout(r, 100));
    expect((await api.getOpportunity(sql.id)).fixes?.asked[0]).toMatchObject({ finding_id: fault.finding_id, state: 'written', fix: { proven: true } });
    // Opened before, it is what the button's request answers; opening one is the server's own test (fix-pull-request.test.ts)
    const [[fixKey, kept]] = await store.entries<object>('fixes') as [[string, object]];
    await store.set('fixes', fixKey, { ...kept, pullRequest: { label: '#7', url: 'https://github.com/org/app/pull/7', branch: `${PRODUCT.id}/x`, into: 'main', opened_by: 'ana', opened_at: new Date().toISOString() } });
    expect((await call('openPullRequest', sql.id, fault.finding_id)).pull_request).toMatchObject({ label: '#7', into: 'main' });
    setProjectScope(null);
    await call('forgetModel');

    await call('takeBackup');
    await call('getBackups');
    await call('getAuditLog', { limit: 50 });
  }, 300_000);

  it('every change the server takes has its words in the audit trail, with what it was done to', async () => {
    const { paths } = (await app.inject({ url: '/api/v1/openapi.json', headers: { authorization: `Bearer ${token}` } })).json() as { paths: Record<string, Record<string, unknown>> };
    const unsaid = Object.entries(paths).flatMap(([path, its]) => Object.keys(its).filter((method) => method !== 'get' && method !== 'parameters').map((method) => ({ method: method.toUpperCase(), url: path.replace(/\{[^}]+\}/g, 'x') })))
      .filter((request) => auditSentence(request).endsWith(request.url)).map(({ method, url }) => `${method} ${url}`);
    expect(unsaid).toEqual([]);
    const { data } = await api.getAuditLog({ limit: 200, kind: 'changes' });
    expect(data.map((e) => auditLine(e).what)).toEqual(expect.arrayContaining(['saved the token for team.example.test', 'removed the token for team.example.test']));
  });

  it('every answer is what the function says it returns', () => {
    const checker = program().getTypeChecker();
    const types = resolvedTypes(program(), ENTRY);
    const found: Array<Mismatch & { fn: string }> = [];
    for (const [name, value] of Object.entries(answers)) {
      const type = types.get(name);
      expect(type, `${name} is not a function of src/lib/api`).toBeDefined();
      for (const m of mismatches(checker, type!, value)) found.push({ fn: name, ...m });
    }
    expect(found.map((m) => `${m.fn}: ${m.path} is ${m.actual}, the type says ${m.expected}`)).toEqual([]);
  });

  it('every function of the client is called above, or says why it is not', () => {
    const names = [...resolvedTypes(program(), ENTRY).keys()];
    const unaccounted = names.filter((n) => !(n in answers) && !(n in NOT_CALLED));
    expect(unaccounted).toEqual([]);
    // A function listed as not called that is called after all, or no longer exists, is a stale reason
    expect(Object.keys(NOT_CALLED).filter((n) => n in answers || !names.includes(n))).toEqual([]);
  });

  it('the lists the checks rest on are not empty: an empty list checks nothing in it', () => {
    const empty = Object.entries(answers).filter(([name, value]) => {
      const list = Array.isArray(value) ? value : value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data) ? (value as { data: unknown[] }).data : null;
      return list !== null && list.length === 0 && !EMPTY_BY_DESIGN.has(name);
    }).map(([name]) => name);
    expect(empty).toEqual([]);
  });
});

/** Lists this scenario leaves empty, and why: they are checked only as lists. */
const EMPTY_BY_DESIGN = new Map<string, string>([
  ['getSsoSessions', 'a session made by signing in through a real identity provider'],
]);
