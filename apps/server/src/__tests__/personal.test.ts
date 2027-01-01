/**
 * A server that is one person's, on the computer their code is on: a folder
 * analyzed in a terminal is there with nothing analyzed again, and whatever
 * is found or decided on one side is what the other shows. The terminal's
 * side is the engine's own record of a folder (`keepRun`, `keepOpportunities`),
 * which is all the command line writes.
 */

import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PRODUCT, type Opportunity } from '#core';
import { analyzeProject, graphFileIn, keepOpportunities, keepRun, loadOpportunityManager, readAnalysisSummary, readRunHistory } from '#engine';
import { createGraphClient } from '#graph';
import { createServer } from '../index.js';
import { onServerEvent, type WSEvent } from '../events/bus.js';
import { eventually, waitWhile } from './helpers/eventually.js';
import { signIn } from './helpers/sign-in.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const { headers } = await signIn('admin', 'personal-admin');

let app: FastifyInstance;
let dir = '';
let folder = '';
let project = '';
const events: WSEvent[] = [];

const ask = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const answer = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  expect(answer.statusCode, answer.body).toBeLessThan(300);
  return answer.body ? answer.json().data : undefined;
};
const opportunities = async (): Promise<Opportunity[]> => {
  const data = await ask('GET', `/api/v1/opportunities?limit=200&project=${project}`);
  return Array.isArray(data) ? data : data.opportunities;
};
const inFolder = async (): Promise<Opportunity[]> => (await loadOpportunityManager(folder))!.list();

/** What `analyze` does in a terminal, in the project's folder. */
async function inATerminal(id: string, outcomes: Parameters<typeof keepRun>[1]['outcomes'] = []): Promise<void> {
  const run = await analyzeProject(dir, { gitHistory: false });
  const graph = await createGraphClient({ provider: 'sqlite', sqlitePath: graphFileIn(folder) });
  await graph.syncSnapshot(`engine:${run.facts.name}`, run.entities, run.relationships);
  await graph.dispose();
  await keepRun(folder, { id, run, opportunities: run.opportunities, outcomes, graph: { entities: run.entities.length, relationships: run.relationships.length } });
}

beforeAll(async () => {
  vi.stubEnv(PRODUCT.setting('PERSONAL'), '1');
  vi.stubEnv('HOST', '127.0.0.1');
  dir = await mkdtemp(join(tmpdir(), 'personal-'));
  folder = join(dir, PRODUCT.folder);
  await cp(FIXTURE, dir, { recursive: true });
  await mkdir(folder, { recursive: true });
  onServerEvent((event) => { events.push(event); });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('a folder of this computer', () => {
  it('that was analyzed in a terminal is there whole, and nothing is analyzed again', async () => {
    await inATerminal('first');
    project = (await ask('POST', '/api/v1/projects', { name: 'Mine', repository: dir })).slug;

    const there = await inFolder();
    expect(there.length).toBeGreaterThan(5);
    expect((await opportunities()).map((o) => o.id).sort()).toEqual(there.map((o) => o.id).sort());
    const runs = (await ask('GET', `/api/v1/analysis/history?project=${project}`)) as Array<{ id: string; healthScore: number }>;
    expect(runs).toMatchObject([{ id: 'first', healthScore: (await readRunHistory(folder))[0]!.health }]);
    expect((await ask('GET', `/api/v1/projects/${project}`)).healthScore).toBe(runs[0]!.healthScore);
    // The graph is the folder's own, not a copy
    const found = await ask('GET', `/api/v1/graph/stats?project=${project}`);
    expect(found.total_entities).toBe((await readAnalysisSummary(folder))!.graph.entities);
  });

  it('keeps what is decided in the dashboard, for the next command in a terminal', async () => {
    const [{ id }] = await opportunities() as [Opportunity];
    await ask('PATCH', `/api/v1/opportunities/${id}?project=${project}`, { status: 'accepted', reason: 'This week' });
    expect((await inFolder()).find((o) => o.id === id)?.status).toBe('accepted');
  });

  it('shows what is decided in a terminal, and tells the pages that are open', async () => {
    const before = await inFolder();
    const mine = before.find((o) => o.status === 'proposed')!;
    await keepOpportunities(folder, before.map((o) => (o.id === mine.id ? { ...o, status: 'rejected' } : o)));
    // Nobody asked anything: the folder says it changed
    await eventually(() => events.some((e) => e.type === 'opportunity:updated' && (e.data as { id: string; to: string }).id === mine.id && (e.data as { to: string }).to === 'rejected') || undefined, 'the pages to be told');
    expect((await opportunities()).find((o) => o.id === mine.id)?.status).toBe('rejected');
  });

  it('keeps an analysis asked for in the dashboard where a terminal keeps its own, every decision in it', async () => {
    await ask('POST', '/api/v1/analyze', { path: dir });
    // The summary is the last of it to be written
    const summary = await eventually(async () => {
      const latest = await readAnalysisSummary(folder);
      return latest?.run_id !== 'first' && latest ? latest : undefined;
    }, 'the run to be in the folder');
    const here = async () => (await ask('GET', `/api/v1/analysis/history?project=${project}`)) as Array<{ id: string }>;
    await eventually(async () => (await here()).some((run) => run.id === summary.run_id) || undefined, 'the run to be in the history');
    expect(await here()).toHaveLength(2);
    expect(summary.project).toBe((await readRunHistory(folder))[0]!.project);
    expect((await inFolder()).map((o) => o.status).sort()).toEqual(expect.arrayContaining(['accepted', 'proposed', 'rejected']));
    // One graph, of one project: what the terminal wrote was written over, not beside
    expect((await ask('GET', `/api/v1/graph/stats?project=${project}`)).total_entities).toBe(summary.graph.entities);
  });

  it('has in its history what an analysis in a terminal verified', async () => {
    const [{ id, tags }] = await inFolder() as [Opportunity];
    await inATerminal('third', [{ opportunityId: id, ruleId: tags[0]!, kind: 'validated', before: 2, after: 0, at: new Date().toISOString() }]);
    const runs = (await ask('GET', `/api/v1/analysis/history?project=${project}`)) as Array<{ id: string }>;
    expect(runs).toHaveLength(3);
    expect(await ask('GET', `/api/v1/outcomes?project=${project}`)).toMatchObject([{ kind: 'validated', opportunityId: id }]);
  });

  it('is a person\'s own: deleting the project leaves what is in it', async () => {
    await waitWhile(async () => (await ask('GET', `/api/v1/analysis/status?project=${project}`)).running, 'the analysis runs');
    await ask('DELETE', `/api/v1/projects/${project}`);
    expect((await readRunHistory(folder))).toHaveLength(3);
    expect((await stat(graphFileIn(folder))).size).toBeGreaterThan(0);
    expect(await readFile(join(folder, '.gitignore'), 'utf8')).toContain('!config.json');
    // And adding it again brings all of it back
    project = (await ask('POST', '/api/v1/projects', { name: 'Mine again', repository: dir })).slug;
    expect(await ask('GET', `/api/v1/analysis/history?project=${project}`)).toHaveLength(3);
    expect((await opportunities()).length).toBe((await inFolder()).length);
  });

  it('is listed as it stands now, though nobody opened it since', async () => {
    await inATerminal('fourth');
    const [listed] = (await ask('GET', '/api/v1/projects')) as Array<{ lastAnalysis: string }>;
    expect(listed!.lastAnalysis).toBe((await readRunHistory(folder)).map((run) => new Date(Date.parse(run.analyzed_at) + run.duration_ms).toISOString()).at(-1));
  });

  it('keeps no code of its results once the person says so, in the folder either', async () => {
    await ask('PATCH', '/api/v1/config', { keep_code: false });
    expect(JSON.parse(await readFile(join(folder, 'code.json'), 'utf8'))).toMatchObject({ files: {}, off: 'workspace' });
  });
});

describe('the person of this computer', () => {
  const BIN = fileURLToPath(new URL('../../dist/bin.js', import.meta.url));
  const run = async (settings: Record<string, string>, ...args: string[]) => promisify(execFile)(process.execPath, [BIN, 'let-in', ...args], { env: { ...process.env, NODE_ENV: 'development', ...settings } })
    .then(({ stdout }) => ({ code: 0, says: stdout }), (err: { code: number; stderr: string }) => ({ code: err.code, says: err.stderr }));

  it('is let in with nothing to type, once for each who enters, always as the same account', async () => {
    const data = await mkdtemp(join(tmpdir(), 'personal-data-'));
    const settings = { DATABASE_PATH: join(data, 'store.db'), [PRODUCT.setting('PERSONAL')]: '1' };
    const first = await run(settings, '2');
    const tokens = first.says.trim().split('\n');
    expect(tokens).toHaveLength(2);
    expect(new Set(tokens).size).toBe(2);
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect((await run(settings)).code).toBe(0);
    expect((await run(settings, 'many')).says).toContain('A number from 1');
    await rm(data, { recursive: true, force: true });
  });

  it('has no such way in on a server that is not theirs alone', async () => {
    const data = await mkdtemp(join(tmpdir(), basename('hosted-data-')));
    const refused = await run({ DATABASE_PATH: join(data, 'store.db'), [PRODUCT.setting('PERSONAL')]: '' });
    expect(refused).toMatchObject({ code: 1 });
    expect(refused.says).toContain('people sign in to it');
    await rm(data, { recursive: true, force: true });
  });
});
