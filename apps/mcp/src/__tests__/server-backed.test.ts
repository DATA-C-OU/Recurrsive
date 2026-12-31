/**
 * The server-backed tools and resources against the real server
 * (no mocks): the server runs in this process on an ephemeral port, analyses
 * a copy of the engine's sample app through its API, and the MCP server is
 * driven by a real MCP client over an in-memory transport. The MCP server
 * authenticates with an API key created through the API.
 *
 * Covers: every server-backed tool and resource on real data, the server's
 * response shapes, NO_ANALYSIS before the first analysis, an unreachable
 * server, missing, invalid and under-privileged credentials, and the
 * User-Agent the MCP server sends.
 */

import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac, randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { PRODUCT, VERSION } from '#core';
import { createServer as createApiServer } from '#server';
import { issueSessionToken } from '#server/dist/middleware/auth.js';
import { createUser } from '#server/dist/middleware/users.js';
import { createServer as createMcpServer } from '../server.js';
import { WEBHOOK_EVENTS, WEBHOOK_FORMATS } from '#tools';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const ENV_KEYS = [PRODUCT.setting('API_URL'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN'), PRODUCT.setting('ALLOWED_PATHS'), 'OUTBOUND_ALLOWED_HOSTS', 'JWT_SECRET'];

type ApiServer = Awaited<ReturnType<typeof createApiServer>>;

let saved: Record<string, string | undefined>;
let app: ApiServer;
let apiUrl: string;
let apiKey: string;
let adminAuth: Record<string, string>;
let viewerToken: string;
let client: Client;
let dir: string;
let receiver: HttpServer;
let receiverUrl: string;
const received: Array<{ headers: Record<string, string | string[] | undefined>; body: string }> = [];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as Array<{ type: string; text: string }>;
  return { text: content[0]!.text, isError: result.isError === true };
}

async function toolJson(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const { text, isError } = await callTool(name, args);
  expect(isError, text).toBe(false);
  return JSON.parse(text);
}

async function readResource(uri: string): Promise<string> {
  const result = await client.readResource({ uri });
  return (result.contents[0] as { text: string }).text;
}

/** Run `fn` with some environment variables changed, then restore them. */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** The admin's own API call (setup), through the same server. */
async function api(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown): Promise<any> {
  const res = await app.inject({ method, url, headers: adminAuth, ...(payload !== undefined ? { payload: payload as object } : {}) });
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json();
}

async function analyzeOnServer(): Promise<void> {
  await api('POST', '/api/v1/analyze', { path: dir });
  for (let i = 0; i < 300; i++) {
    const status = (await api('GET', '/api/v1/analysis/status')).data;
    if (status.phase === 'complete') return;
    if (status.phase === 'error') throw new Error(status.error);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the analysis did not finish');
}

/** The project's analysis as the tool says it, once it is over and nothing of it runs or waits. */
async function analyzed(project?: string): Promise<any> {
  const until = Date.now() + 25_000;
  while (Date.now() < until) {
    const status = await toolJson('get_analysis_status', project === undefined ? {} : { project });
    if (status.phase === 'complete' && !status.running && !status.waiting) return status;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Waited 25 s for the analysis to finish');
}

async function opportunities(): Promise<Array<{ id: string; title: string; status: string; tags: string[] }>> {
  const body = await api('GET', '/api/v1/opportunities?limit=200');
  return Array.isArray(body.data) ? body.data : body.data.opportunities;
}

async function unusedPort(): Promise<number> {
  const srv = createNetServer();
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const { port } = srv.address() as AddressInfo;
  await new Promise<void>((r) => srv.close(() => r()));
  return port;
}

// ---------------------------------------------------------------------------
// Setup: the real server, an API key made through the API, a real MCP client
// ---------------------------------------------------------------------------

beforeAll(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  process.env['JWT_SECRET'] = randomBytes(32).toString('hex');
  delete process.env[PRODUCT.setting('API_TOKEN')];

  dir = await mkdtemp(join(tmpdir(), 'mcp-'));
  await cp(FIXTURE, dir, { recursive: true });
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: `${PRODUCT.name} Fixture`,
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: `${PRODUCT.name} Fixture`,
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2026-12-08T00:00:00.000Z',
    GIT_COMMITTER_DATE: '2026-12-08T00:00:00.000Z',
  };
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: seed deterministic fixture'], { cwd: dir, env: gitEnv });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = dir;

  // A local webhook receiver, allowed as an outbound host for this test only
  receiver = createHttpServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => { body += chunk.toString(); });
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', () => r()));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  process.env['OUTBOUND_ALLOWED_HOSTS'] = '127.0.0.1';

  app = await createApiServer({ logger: false, rateLimitMax: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  apiUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  // An API key acts for a real, active user (a key whose owner is gone stops working)
  const owner = await createUser({ username: 'mcp-e2e-admin', email: 'mcp-e2e-admin@example.com', password: 'A-long-enough-passw0rd!', role: 'admin' });
  adminAuth = { authorization: `Bearer ${(await issueSessionToken({ id: owner.id, role: 'admin', username: owner.username }, undefined, 'password')).token}` };
  // A viewer, signed in as a person is: a token acts only through a live session of an account
  const viewerAccount = await createUser({ username: 'mcp-e2e-viewer', email: 'mcp-e2e-viewer@example.com', password: 'A-long-enough-passw0rd!', role: 'viewer' });
  viewerToken = (await issueSessionToken({ id: viewerAccount.id, role: 'viewer', username: viewerAccount.username }, undefined, 'password')).token;

  const created = await api('POST', '/api/v1/api-keys', { name: 'MCP end-to-end test' });
  apiKey = created.data.key;
  expect(apiKey).toEqual(expect.any(String));
  process.env[PRODUCT.setting('API_URL')] = apiUrl;
  process.env[PRODUCT.setting('API_KEY')] = apiKey;

  const mcp = createMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await mcp.connect(serverTransport);
  client = new Client({ name: 'server-backed-test', version: '1.0.0' });
  await client.connect(clientTransport);
}, 60_000);

afterAll(async () => {
  await client?.close();
  await app?.close();
  await new Promise<void>((r) => (receiver ? receiver.close(() => r()) : r()));
  await rm(dir, { recursive: true, force: true });
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

// ---------------------------------------------------------------------------
// Before the first analysis
// ---------------------------------------------------------------------------

describe('before the server has analyzed anything', () => {
  it('list_projects returns the server\'s empty list', async () => {
    expect(await toolJson('list_projects')).toEqual({ projects: [], total: 0 });
  });

  it('get_timeline says there is no analysis yet and how to run one', async () => {
    const { text, isError } = await callTool('get_timeline');
    expect(isError).toBe(true);
    expect(text).toContain(`The ${PRODUCT.name} server at ${apiUrl} has no analysis yet (HTTP 404 NO_ANALYSIS)`);
    expect(text).toContain('Run an analysis on the server first');
    expect(text).toContain('analyze_here tool analyzes in this MCP process only');
  });

  it('get_report and compare_analyses say the same', async () => {
    for (const [name, args] of [['get_report', { format: 'markdown' }], ['compare_analyses', {}]] as const) {
      const { text, isError } = await callTool(name, args);
      expect(isError, name).toBe(true);
      expect(text, name).toContain('NO_ANALYSIS');
    }
  });

  it('a server-backed resource fails its read with the same explanation', async () => {
    await expect(client.readResource({ uri: `${PRODUCT.scheme}projects/nothing-here/summary` })).rejects.toThrow(/has no project "nothing-here"/);
  });

  it('the status resource reports the server as it is', async () => {
    const text = await readResource(`${PRODUCT.scheme}platform/status`);
    expect(text).toContain(`**Server:** ${apiUrl}`);
    expect(text).toContain(`**Version:** ${VERSION}`);
    expect(text).toMatch(/\*\*Store:\*\* \w+/);
    // The process's own memory, in a unit that says something (a share of the host's rounds to 0%)
    expect(Number(/\*\*Server process memory:\*\* (\d+) MB/.exec(text)?.[1])).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------
// Configuration and credentials
// ---------------------------------------------------------------------------

describe('configuration and credential errors', () => {
  it('PROJECT names an unknown project: says how to choose one', async () => {
    const { text, isError } = await withEnv({ [PRODUCT.setting('PROJECT')]: 'no-such-project' }, () => callTool('get_timeline'));
    expect(isError).toBe(true);
    expect(text).toMatch(new RegExp(`no project "no-such-project"\\. Pass \`project\`.*or set ${PRODUCT.setting('PROJECT')}`));
  });

  it('an unreachable server says to start it or say where it is', async () => {
    const url = `http://127.0.0.1:${await unusedPort()}`;
    const { text, isError } = await withEnv({ [PRODUCT.setting('API_URL')]: url }, () => callTool('list_projects'));
    expect(isError).toBe(true);
    expect(text).toContain(`The ${PRODUCT.name} server at ${url} could not be reached`);
    expect(text).toContain(`or ${PRODUCT.setting('API_URL')} in the MCP server's environment`);
    await expect(withEnv({ [PRODUCT.setting('API_URL')]: url }, () => client.readResource({ uri: `${PRODUCT.scheme}projects/list` }))).rejects.toThrow(/could not be reached/);
  });

  it('nobody signed in: HTTP 401, how to sign in once on this computer, and how to give a key', async () => {
    const { text, isError } = await withEnv({ [PRODUCT.setting('API_KEY')]: undefined, [PRODUCT.setting('API_TOKEN')]: undefined }, () => callTool('list_projects'));
    expect(isError).toBe(true);
    expect(text).toContain('requires authentication (HTTP 401');
    expect(text).toContain(`Nobody is signed in to it on this computer: the person runs \`${PRODUCT.command} login <address of its dashboard>\``);
    expect(text).toContain(`Or set ${PRODUCT.setting('API_KEY')}`);
  });

  it('a rejected API key: HTTP 401 naming the variable that holds it', async () => {
    const { text, isError } = await withEnv({ [PRODUCT.setting('API_KEY')]: 'rk_not_a_real_key' }, () => callTool('list_webhooks'));
    expect(isError).toBe(true);
    expect(text).toContain('HTTP 401');
    expect(text).toContain(`The server rejected the credentials in ${PRODUCT.setting('API_KEY')}`);
  });

  it('an API key wins over a session token, and a trailing slash in the URL is ignored', async () => {
    const viewer = viewerToken;
    const result = await withEnv({ [PRODUCT.setting('API_TOKEN')]: viewer, [PRODUCT.setting('API_URL')]: `${apiUrl}/` }, () => callTool('list_audit_events', { limit: 1 }));
    expect(result.isError, result.text).toBe(false);
  });

  it('a session token is sent as a bearer token; a role too low gets HTTP 403 with the server\'s reason', async () => {
    const viewer = viewerToken;
    await withEnv({ [PRODUCT.setting('API_KEY')]: undefined, [PRODUCT.setting('API_TOKEN')]: viewer }, async () => {
      expect(await toolJson('list_projects')).toEqual({ projects: [], total: 0 });
      const { text, isError } = await callTool('list_audit_events');
      expect(isError).toBe(true);
      expect(text).toContain('Permission denied (HTTP 403: This action requires the admin role)');
      expect(text).toContain(`The credentials in ${PRODUCT.setting('API_TOKEN')} belong to a role that may not do this`);
    });
  });
});

// ---------------------------------------------------------------------------
// After two analyses: the second one verifies a fix
// ---------------------------------------------------------------------------

describe('after the server analyzed the sample app twice, verifying a fix', () => {
  let fixedId: string;
  let health: { overall: number; previous_score: number | null };

  beforeAll(async () => {
    await analyzeOnServer();
    const target = (await opportunities()).find((o) => o.tags.includes('security.insecure-random-token'));
    expect(target).toBeDefined();
    fixedId = target!.id;
    for (const status of ['accepted', 'in_progress', 'implemented']) {
      await api('PATCH', `/api/v1/opportunities/${fixedId}`, { status, reason: 'replacing Math.random() tokens' });
    }
    const file = join(dir, 'src/server.ts');
    const src = await readFile(file, 'utf8');
    await writeFile(file, src.replace('export const token = Math.random().toString(36);', 'export const token = crypto.randomUUID();'));
    await analyzeOnServer();
    health = (await api('GET', '/api/v1/health-score')).data;
  }, 120_000);

  it('list_projects returns the server\'s project record', async () => {
    const result = await toolJson('list_projects');
    expect(result.total).toBe(1);
    expect(result.projects[0]).toMatchObject({ repository: dir, language: 'typescript', healthScore: health.overall, engineChanged: false });
    expect(result.projects[0].lastAnalysis).toEqual(expect.any(String));
    expect(Object.keys(result.projects[0]).sort()).toEqual(
      ['asksOutside', 'branch', 'commit', 'commitsUrl', 'createdAt', 'description', 'engineChanged', 'engineVersion', 'frameworks', 'healthScore', 'id', 'language', 'lastAnalysis', 'lastFailure', 'look', 'name', 'repository', 'slug', 'standing', 'staysCurrent', 'updatedAt'],
    );
    // Where it stands is what its own inbox and gate say
    const inbox = await toolJson('what_next');
    expect(result.projects[0].standing).toMatchObject({ open: inbox.open, next: { id: inbox.next.id }, gate: { verdict: (await toolJson('check_gate')).verdict } });
  });

  it('get_project returns one project by its ID or its slug; an unknown one is a clear 404', async () => {
    const { projects } = await toolJson('list_projects');
    expect(await toolJson('get_project', { id: projects[0].id })).toEqual(projects[0]);
    expect(await toolJson('get_project', { id: projects[0].slug })).toEqual(projects[0]);
    const { text, isError } = await callTool('get_project', { id: 'no-such-project' });
    expect(isError).toBe(true);
    expect(text).toBe('Error: could not get project no-such-project. Not found (HTTP 404: Project not found).');
  });

  it('check_gate gives the server\'s verdict for the project: its open opportunities judged by the rules in force', async () => {
    const gate = await toolJson('check_gate');
    const direct = await (await fetch(`${apiUrl}/api/v1/gate`, { headers: adminAuth })).json() as { data: unknown };
    expect(gate).toEqual(direct.data);
    expect(gate.verdict).toBe('fail');
    expect(gate.summary).toMatch(/^The gate fails: \d+ open opportunit(y fails|ies fail) the gate \(at or above "critical"\)\.$/);
    expect(gate.rules_summary).toBe('Fails on what the code added to an open opportunity at "high" or above, and on any open opportunity at "critical" or above; warns at "medium" or above (the default rules).');
    expect(gate.failing.length).toBeGreaterThan(0);
  });

  it('what_next gives what to do now in the project, as the server says it', async () => {
    const inbox = await toolJson('what_next');
    const direct = await (await fetch(`${apiUrl}/api/v1/inbox`, { headers: adminAuth })).json() as { data: unknown };
    expect(inbox).toEqual(direct.data);
    expect(inbox.next).toEqual(inbox.sections[0].items[0]);
    // The fix the second analysis verified is the news of the latest one
    expect(inbox.sections.find((s: { key: string }) => s.key === 'verified').items.map((i: { id: string }) => i.id)).toContain(fixedId);
  });

  it('the server\'s opportunities: listed in rank order, read with their decision and issue, and decided as the key\'s owner', async () => {
    const listed = await toolJson('list_opportunities', { status: 'open', limit: 5 });
    const direct = await (await fetch(`${apiUrl}/api/v1/opportunities?status=open`, { headers: adminAuth })).json() as { data: Array<{ id: string }>; total: number };
    expect(listed.total).toBe(direct.total);
    expect(listed.opportunities.map((o: { id: string }) => o.id)).toEqual(direct.data.slice(0, 5).map((o) => o.id));
    expect(listed.opportunities.map((o: { rank: number }) => o.rank)).toEqual(listed.opportunities.map((_: unknown, i: number) => i + 1));
    expect(Object.keys(listed.opportunities[0]).sort()).toEqual(['category', 'first_place', 'id', 'places', 'rank', 'severity', 'status', 'title']);

    // The fix the second analysis verified: closed, with no issue (the project is not tracked)
    const verified = await toolJson('get_opportunity', { id: fixedId });
    expect(verified).toMatchObject({ id: fixedId, status: 'validated', resolution: 'verified', issue: null });

    const target = listed.opportunities[0];
    // One in full: each case with its places and their code as numbered text, said once
    const inFull = await toolJson('get_opportunity', { id: target.id });
    expect(inFull.cases).toHaveLength(inFull.case_count);
    expect(inFull.cases[0].places[0].at).toMatch(/:\d+/);
    expect(inFull.cases[0].places[0].code).toMatch(/^ +\d+ \| /);
    expect(inFull).not.toHaveProperty('locations');
    expect(inFull).not.toHaveProperty('evidence');
    // How a place is reached, step by step, where a rule followed the calls to it
    const blocking = (await toolJson('list_opportunities', { category: 'performance' })).opportunities.find((o: { title: string }) => o.title.startsWith('Work that holds'));
    const reached = await toolJson('get_opportunity', { id: blocking.id });
    expect(reached.cases[0].places[0].way[0]).toEqual({ says: 'POST /items/:id/archive', at: expect.stringMatching(/^src\/server\.ts:\d+$/), code: expect.stringContaining('/items/:id/archive') });
    // The prompt for another agent repeats all of this
    expect(inFull).not.toHaveProperty('fix');
    const accepted = await toolJson('decide_opportunities', { ids: [target.id, 'no-such-id'], status: 'accepted', reason: 'taken on by the agent' });
    expect(accepted.decided).toEqual([expect.objectContaining({ id: target.id, status: 'accepted', decision_reason: 'taken on by the agent' })]);
    expect(accepted.refused).toEqual([{ id: 'no-such-id', message: expect.stringMatching(/not found/i) }]);
    // A rejection says whether the finding is wrong here; a move none of them can make is an error with why
    const unsaid = await callTool('decide_opportunities', { ids: [target.id], status: 'rejected' });
    expect(unsaid.isError).toBe(true);
    expect(unsaid.text).toContain('pass false_positive');
    const refused = await callTool('decide_opportunities', { ids: [target.id], status: 'implemented' });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain(target.id);
    expect(await callTool('decide_opportunities', { ids: [target.id], status: 'validated' })).toMatchObject({ isError: true });
    const rejected = await toolJson('decide_opportunities', { ids: [target.id], status: 'rejected', false_positive: true, reason: 'generated code' });
    expect(rejected.decided).toEqual([expect.objectContaining({ status: 'rejected', false_positive: true, decision_reason: 'generated code' })]);
    // A viewer reads, and may neither decide nor undo
    await withEnv({ [PRODUCT.setting('API_KEY')]: undefined, [PRODUCT.setting('API_TOKEN')]: viewerToken }, async () => {
      expect((await toolJson('get_opportunity', { id: target.id })).status).toBe('rejected');
      for (const [tool, args] of [['decide_opportunities', { ids: [target.id], status: 'proposed' }], ['undo_decisions', { ids: [target.id] }]] as const) {
        const { text, isError } = await callTool(tool, args);
        expect(isError).toBe(true);
        expect(text).toContain('HTTP 403');
      }
    });
    // Rejected by mistake: it is taken on again, with the reason it had; once only
    const undone = await toolJson('undo_decisions', { ids: [target.id] });
    expect(undone.undone).toEqual([expect.objectContaining({ id: target.id, status: 'accepted', decision_reason: 'taken on by the agent', false_positive: null })]);
    const again = await callTool('undo_decisions', { ids: [target.id] });
    expect(again).toMatchObject({ isError: true, text: expect.stringContaining('no decision to undo') });
    // Back to where it was, for the tests after this one
    await toolJson('decide_opportunities', { ids: [target.id], status: 'proposed' });
  });

  it('compare_projects ranks the projects with the average of the analyzed ones', async () => {
    const result = await toolJson('compare_projects');
    expect(result).toMatchObject({ total: 1, analyzed: 1, average_health_of_analysed: health.overall });
    expect(result.projects[0]).toMatchObject({ healthScore: health.overall, language: 'typescript' });
  });

  it('get_timeline returns both recorded runs and the verified fix', async () => {
    const result = await toolJson('get_timeline');
    expect(result.runs_on_record).toBe(2);
    // Both runs are of this month, or the first is of the one before when the test crosses midnight
    expect(result.months[0]).toMatchObject({ overall_health: health.overall, engine_changed: false });
    expect(result.months.reduce((n: number, m: { changes: { validated: number } }) => n + m.changes.validated, 0)).toBe(1);
    const [first, second] = result.snapshots;
    expect(first.run).toBe(1);
    expect(second.run).toBe(2);
    expect(second.overall_health).toBe(health.overall);
    expect(first.overall_health).toBe(health.previous_score);
    expect(second.finding_count).toBe(first.finding_count - 1);
    expect(second.changes.validated).toBe(1);
    expect(result.events.some((e: { type: string }) => e.type === 'fix_verified')).toBe(true);
    expect(result.total_events).toBeGreaterThanOrEqual(3);

    const limited = await toolJson('get_timeline', { last_runs: 1, events: 1, months: 0 });
    expect(limited.snapshots.map((s: { run: number }) => s.run)).toEqual([2]);
    expect(limited.events).toHaveLength(1);
    expect(limited.months).toEqual([]);
  });

  it('compare_analyses compares the latest run with the one before', async () => {
    const result = await toolJson('compare_analyses');
    expect(result.baseline.run).toBe(1);
    expect(result.target.run).toBe(2);
    expect(result.change.finding_count).toBe(-1);
    expect(result.change.overall_health).toBe(health.overall - health.previous_score!);
    // One medium finding fewer is 2 points of the index's sum: it never lowers the rounded score, and does not always raise it
    expect(result.change.overall_health).toBeGreaterThanOrEqual(0);
    expect(result.outcomes_recorded_after_baseline.validated).toBe(1);
    expect(result.dimensions).toHaveLength(9);
    expect(result.dimensions.reduce((n: number, d: { target_findings: number; baseline_findings: number }) => n + d.target_findings - d.baseline_findings, 0)).toBe(-1);
  });

  it('compare_analyses refuses runs that do not exist', async () => {
    for (const args of [{ baseline_run: 2, target_run: 2 }, { target_run: 3 }]) {
      const { text, isError } = await callTool('compare_analyses', args);
      expect(isError).toBe(true);
      expect(text).toContain('The server has recorded runs 1 to 2');
    }
  });

  it('search finds an opportunity of the analysis by its title', async () => {
    const opp = (await opportunities()).find((o) => o.id !== fixedId)!;
    const query = opp.title.slice(0, 20);
    const all = await toolJson('search', { query });
    expect(all.results.find((r: { id: string; type: string }) => r.id === opp.id && r.type === 'opportunity')).toMatchObject({ status: opp.status, severity: opp.severity, place: expect.any(String) });
    // By the id a person was given, or the first part of it
    expect((await toolJson('search', { query: opp.id.slice(0, 8), limit: 1 })).results[0]).toMatchObject({ id: opp.id });
    const scoped = await toolJson('search', { query, scope: 'findings' });
    expect(scoped.results.every((r: { type: string }) => r.type === 'finding')).toBe(true);
  });

  it('get_report returns the server\'s report in each format', async () => {
    const markdown = await callTool('get_report', { format: 'markdown' });
    expect(markdown.isError).toBe(false);
    // The one report every surface renders: titled for the project, the health index with its coverage
    expect(markdown.text).toMatch(new RegExp(`^# ${PRODUCT.name} report: `));
    expect(markdown.text).toMatch(/\*\*Health index \d+\/100\.\*\* All \d+ rules ran\./);
    const sarif = JSON.parse((await callTool('get_report', { format: 'sarif' })).text);
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0].results.length).toBeGreaterThan(0);
    const json = JSON.parse((await callTool('get_report', { format: 'json' })).text);
    expect(json).toMatchObject({ report: 'analysis', version: 1, coverage: { recorded: true, complete: true } });
    // Closed opportunities are counted apart: the fix verified above is one of them
    expect(json.opportunities.closed.validated).toBeGreaterThan(0);
    expect(json.opportunities.open.every((o: { status: string }) => !['validated', 'rejected', 'archived'].includes(o.status))).toBe(true);
  });

  it('list_audit_events reads the audit log, which names the MCP server as the client', async () => {
    const result = await toolJson('list_audit_events', { limit: 1000 });
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.events.some((e: { userAgent: string; url: string }) => e.userAgent === `${PRODUCT.mcpCommand}/${VERSION}` && e.url.startsWith('/api/v1/timeline'))).toBe(true);
    const writes = await toolJson('list_audit_events', { action: 'write', limit: 1000 });
    expect(writes.events.length).toBeGreaterThan(0);
    expect(writes.events.every((e: { action: string }) => e.action === 'write')).toBe(true);
  });


  it('the project, timeline and analytics resources render the server\'s data', async () => {
    const list = await readResource(`${PRODUCT.scheme}projects/list`);
    expect(list).toContain('**Projects:** 1');
    expect(list).toContain(`| ${health.overall}/100 |`);
    expect(await readResource(`${PRODUCT.scheme}projects/comparison`)).toContain(`**Average health of the 1 analyzed project:** ${health.overall}/100`);

    // The pages of the project are listed by its name: nobody has to know its slug
    const { resources } = await client.listResources();
    const page = (title: string): string => resources.find((r) => r.uri.startsWith(`${PRODUCT.scheme}projects/`) && r.title?.endsWith(`: ${title}`))?.uri ?? '';
    const timeline = await readResource(page('timeline'));
    expect(timeline).toContain('**Completed analyses:** 2');
    expect(timeline).toMatch(new RegExp(`\\| 2 \\| [^|]+ \\| ${health.overall}/100 \\|`));
    expect(timeline).toContain('**Fix verified: ');

    const analytics = await readResource(page('summary'));
    const gained = health.overall - health.previous_score!;
    expect(analytics).toContain(`**Health score:** ${health.overall}/100 (${gained === 0 ? 'unchanged' : `+${gained}`} since the previous run)`);
    expect(analytics).toContain('**Fixes verified by re-analysis:** 1');
    expect(analytics).toContain('**Analysis runs on record:** 2 (2 completed)');
    // every cell of a table is something the server sent
    expect(analytics).toMatch(/\| Dimension \| Score \| Trend \| Basis \|/);
    expect(analytics).not.toMatch(/undefined|null|NaN/);

  });

  it('webhooks: register, test (a real delivery), disable, list and delete', async () => {
    const events = (await api('GET', '/api/v1/webhooks/events')).data.map((e: { event: string }) => e.event);
    expect([...WEBHOOK_EVENTS]).toEqual(events);

    expect(await toolJson('list_webhooks')).toEqual({ webhooks: [], total: 0 });
    const hook = await toolJson('add_webhook', { url: receiverUrl, events: ['analysis.complete', 'outcome.validated'], secret: 'whsec-test' });
    expect(hook).toMatchObject({ address: receiverUrl, format: 'json', events: ['analysis.complete', 'outcome.validated'], active: true, signed: true, last_delivery: { event: 'test', status: 'success' } });
    expect(JSON.stringify(hook)).not.toMatch(/whsec-test|secretEnc|"secret"/);

    const test = await toolJson('manage_webhook', { webhook_id: hook.id, action: 'test' });
    expect(test).toMatchObject({ delivery: { success: true }, webhook: { id: hook.id } });
    const delivery = received.at(-1)!;
    expect(delivery.headers[`x-${PRODUCT.id}-event`]).toBe('test');
    expect(delivery.headers[`x-${PRODUCT.id}-signature`]).toBe(`sha256=${createHmac('sha256', 'whsec-test').update(delivery.body).digest('hex')}`);
    expect(JSON.parse(delivery.body)).toMatchObject({ event: 'test', project: null, data: { sends: hook.sends } });

    expect(await toolJson('manage_webhook', { webhook_id: hook.id, action: 'disable' })).toMatchObject({ id: hook.id, active: false });
    const listed = await toolJson('list_webhooks');
    expect(listed.webhooks[0]).toMatchObject({ id: hook.id, active: false, signed: true, delivery_count: 2, failure_count: 0 });
    expect(JSON.stringify(listed)).not.toMatch(/whsec-test|secretEnc|"secret"/);

    const status = await readResource(`${PRODUCT.scheme}webhooks/status`);
    expect(status).toContain('**Registered:** 1 (0 active)');
    expect(status).toContain(`| ${hook.id} | ${receiverUrl} | Analyses that complete and verified fixes, of every project | paused | 2 | 0 | test: success (`);
    for (const event of WEBHOOK_EVENTS) expect(status).toContain(`\`${event}\``);

    expect(await toolJson('manage_webhook', { webhook_id: hook.id, action: 'enable' })).toMatchObject({ active: true });
    expect(await toolJson('manage_webhook', { webhook_id: hook.id, action: 'delete' })).toEqual({ id: hook.id, deleted: true });
    expect(await toolJson('list_webhooks')).toEqual({ webhooks: [], total: 0 });

    const missing = await callTool('manage_webhook', { webhook_id: hook.id, action: 'test' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain(`Not found (HTTP 404: Webhook ${hook.id} not found)`);
  });

  it('add_webhook needs an address alone, and says what it is sent by default', async () => {
    expect([...WEBHOOK_FORMATS]).toEqual((await api('GET', '/api/v1/webhooks/formats')).data.map((f: { format: string }) => f.format));
    const hook = await toolJson('add_webhook', { url: receiverUrl });
    expect(hook).toMatchObject({ format: 'json', sends: 'Everything that happens, of every project' });
    await toolJson('manage_webhook', { webhook_id: hook.id, action: 'delete' });
  });

  it('the findings, by rule and by where, with what each says; and the health with what takes points off it', async () => {
    const all = await toolJson('list_findings', { limit: 200 });
    const direct = (await app.inject({ method: 'GET', url: '/api/v1/findings?limit=200', headers: adminAuth })).json() as { data: Array<{ id: string }>; total: number };
    expect(all.total).toBe(direct.total);
    expect(all.findings.map((f: { id: string }) => f.id)).toEqual(direct.data.map((f) => f.id));
    const { rule } = all.findings[0];
    const ofRule = await toolJson('list_findings', { rule });
    expect(ofRule.findings.every((f: { rule: string }) => f.rule === rule)).toBe(true);
    expect(ofRule.total).toBe(all.findings.filter((f: { rule: string }) => f.rule === rule).length);
    // Asked where, a finding is given by its places there
    const there = await toolJson('list_findings', { path: 'src/server.ts' });
    expect(there.findings.length).toBeGreaterThan(0);
    for (const f of there.findings) expect(f.at.every((at: string) => at.startsWith('src/server.ts'))).toBe(true);

    const health = await toolJson('get_health');
    expect(health).toMatchObject({ findings: all.total, formula: expect.stringContaining('100') });
    expect(health.dimensions.every((d: { dimension: string; evidence: string[] }) => d.dimension && Array.isArray(d.evidence))).toBe(true);
  });

  it('the rules in short, by category and language, and one in full with what it found here', async () => {
    const all = await toolJson('list_rules');
    expect(all.total).toBeGreaterThan(50);
    expect(Object.keys(all.rules[0]).sort()).toEqual(['category', 'enabled', 'found', 'id', 'languages', 'severity', 'title']);
    const go = await toolJson('list_rules', { language: 'Go', category: 'security' });
    expect(go.total).toBeLessThan(all.total);
    expect(go.rules.every((r: { category: string; languages: string[] | null }) => r.category === 'security' && (r.languages === null || r.languages.includes('go')))).toBe(true);
    const one = await toolJson('list_rules', { rule: 'security.insecure-random-token' });
    expect(one).toMatchObject({ rationale: expect.any(String), fix: expect.any(String), precision: expect.any(Number) });
    expect(one.found[0]).toMatchObject({ state: 'fixed' });
    expect(one.examples[0]).toMatchObject({ language: 'TypeScript', files: [{ change: expect.stringMatching(/^-.*Math\.random/m) }] });
    expect(await callTool('list_rules', { rule: 'no.such-rule' })).toMatchObject({ isError: true, text: expect.stringContaining('No rule has the id "no.such-rule"') });
  });

  it('the map, an entity by its path, and what a change of it could affect', async () => {
    const map = await toolJson('map_system');
    expect(map.parts.length).toBeGreaterThan(0);
    expect(map.parts.reduce((n: number, p: { open_opportunities: number }) => n + p.open_opportunities, 0)).toBeGreaterThan(0);

    const file = await toolJson('get_entity', { entity: 'src/db.ts' });
    expect(file).toMatchObject({ name: 'src/db.ts', type: 'file' });
    const importedBy = file.connections.find((c: { kind: string }) => c.kind === 'Imported by');
    expect(importedBy.with.map((e: { name: string }) => e.name)).toContain('src/server.ts');

    const affected = await toolJson('trace_entity', { entity: 'src/db.ts' });
    expect(affected).toMatchObject({ direction: 'in', of: { name: 'src/db.ts' } });
    expect(affected.nearest).toContainEqual(expect.objectContaining({ name: 'src/server.ts', steps: 1 }));
    expect(affected.direct).toBe(importedBy.total);
    const chain = await toolJson('trace_entity', { entity: 'src/server.ts', direction: 'out', to: 'src/db.ts' });
    expect(chain.chain.map((e: { name: string }) => e.name)).toEqual(['src/server.ts', 'src/db.ts']);
    expect((await toolJson('trace_entity', { entity: 'src/db.ts', direction: 'out', to: 'src/server.ts' })).chain).toBeNull();
    expect(await callTool('get_entity', { entity: 'no/such/file.ts' })).toMatchObject({ isError: true, text: expect.stringContaining('Entity not found: no/such/file.ts') });
  });

  it('a project connected to no metrics says so', async () => {
    expect(await toolJson('get_production')).toEqual({ source: null, read: null });
  });

  it('add_webhook refuses an address the server may not call, with the server\'s reason', async () => {
    const { text, isError } = await callTool('add_webhook', { url: 'http://10.0.0.1/hook', events: ['analysis.complete'] });
    expect(isError).toBe(true);
    expect(text).toContain('The server refused the request (HTTP 400: url rejected: Host "10.0.0.1" resolves to a non-public address');
  });

  it('start_analysis asks the server for the project again, and get_analysis_status says how far it is', async () => {
    const projects = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: adminAuth })).json().data as Array<{ id: string; slug: string; repository: string }>;
    const project = projects.find((p) => p.repository === dir)!;
    const runs = async (): Promise<number> => ((await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${project.id}`, headers: adminAuth })).json().data as unknown[]).length;
    const before = await runs();

    const asked = await withEnv({ [PRODUCT.setting('PROJECT')]: project.slug }, () => toolJson('start_analysis', { include_reasoning: false }));
    expect(asked).toMatchObject({ message: 'Analysis started', project: { id: project.id, slug: project.slug } });
    expect(await withEnv({ [PRODUCT.setting('PROJECT')]: project.slug }, () => analyzed())).toMatchObject({ phase: 'complete', project_id: project.id, waiting: null });
    expect(await runs()).toBe(before + 1);

    // What is named is asked for whatever project the connection is for: a project by its slug, a repository by its address
    await withEnv({ [PRODUCT.setting('PROJECT')]: 'another-one' }, async () => {
      for (const named of [{ project: project.slug }, { repository: dir }]) {
        expect(await toolJson('start_analysis', { ...named, include_reasoning: false })).toMatchObject({ project: { id: project.id } });
        await analyzed(project.slug);
      }
      expect(await runs()).toBe(before + 3);
      const refused = await callTool('start_analysis', { repository: '/etc' });
      expect(refused).toMatchObject({ isError: true, text: expect.stringContaining('is not under an allowed directory') });
      // Both at once say two things, and a project's slug is no repository
      expect(await callTool('start_analysis', { project: project.slug, repository: dir })).toMatchObject({ isError: true, text: expect.stringContaining('not both') });
      expect(await callTool('start_analysis', { repository: project.slug })).toMatchObject({ isError: true, text: expect.stringContaining('goes in `project`') });
    });

    // A project the server does not have is said as every server tool says it
    const unknown = await withEnv({ [PRODUCT.setting('PROJECT')]: 'no-such-project' }, () => callTool('start_analysis'));
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toMatch(new RegExp(`no project "no-such-project"\\. Pass \`project\`.*or set ${PRODUCT.setting('PROJECT')}`));
  });

  it('with several projects, says to name one, and reads the one a tool is told, or else the one PROJECT names', async () => {
    const analyzed = (await toolJson('list_projects')).projects[0];
    await api('POST', '/api/v1/projects', { name: 'second', repository: join(tmpdir(), 'mcp-second-project') });
    const unnamed = await callTool('get_timeline');
    expect(unnamed.isError).toBe(true);
    expect(unnamed.text).toMatch(new RegExp(`several projects and none is named\\. Pass \`project\`, an id or slug from list_projects \\(or set ${PRODUCT.setting('PROJECT')}`));
    expect(unnamed.text).toContain(analyzed.slug);
    const named = await withEnv({ [PRODUCT.setting('PROJECT')]: analyzed.slug }, () => callTool('get_timeline'));
    expect(named.isError).toBeFalsy();
    // Told one, whatever the environment names; and every tool that is about one takes it
    expect(await withEnv({ [PRODUCT.setting('PROJECT')]: 'second' }, () => callTool('get_timeline', { project: analyzed.slug }))).toEqual(named);
    const { tools } = await client.listTools();
    const takes = tools.filter((t) => t._meta?.[`${PRODUCT.vendor}/where`] === 'server' && 'project' in (t.inputSchema.properties ?? {})).map((t) => t.name).sort();
    expect(takes).toEqual([
      'check_gate', 'compare_analyses', 'decide_opportunities', 'get_analysis_status', 'get_brief', 'get_entity', 'get_health', 'get_opportunity',
      'get_production', 'get_report', 'get_timeline', 'list_findings', 'list_opportunities', 'map_system', 'search', 'start_analysis',
      'trace_entity', 'undo_decisions', 'what_next', 'write_fix',
    ]);
  });
});
