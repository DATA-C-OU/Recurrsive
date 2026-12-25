/**
 * Several repositories on one server, on the real server and engine (no
 * mocks): each project keeps its own results, decisions, outcomes and
 * timeline; `?project=` names one, and without it a server with several
 * projects refuses (naming them) rather than pick one; one analysis runs at
 * a time; and the routes that need an analysis (exports, the gate,
 * snapshots, search) work on the named project.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { onServerEvent, type WSEvent } from '../events/bus.js';
import { projects } from '../project-states.js';
import { signIn } from './helpers/sign-in.js';
import { eventually, waitWhile } from './helpers/eventually.js';

let app: FastifyInstance;
let dirA = '';
let dirB = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'scope-admin')).token}` };
const events: WSEvent[] = [];
let stopListening: () => void = () => {};

interface Project { id: string; slug: string; name: string; repository: string }
let A: Project;
let B: Project;

const get = async (url: string) => app.inject({ method: 'GET', url, headers: auth });

async function analyze(path: string): Promise<{ id: string; name: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path } });
  expect(res.statusCode, res.body).toBe(202);
  const project = res.json().project as { id: string; name: string };
  return await eventually(async () => {
    const s = (await get(`/api/v1/analysis/status?project=${project.id}`)).json().data;
    if (s.phase === 'complete' && !s.running) return project;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

async function opportunityIds(project?: string): Promise<string[]> {
  const res = await get(`/api/v1/opportunities?limit=200${project ? `&project=${project}` : ''}`);
  expect(res.statusCode, res.body).toBe(200);
  return (res.json().data as Array<{ id: string }>).map((o) => o.id).sort();
}

beforeAll(async () => {
  dirA = await mkdtemp(join(tmpdir(), 'recurrsive-scope-a-'));
  dirB = await mkdtemp(join(tmpdir(), 'recurrsive-scope-b-'));
  await cp(FIXTURE, dirA, { recursive: true });
  await cp(FIXTURE, dirB, { recursive: true });
  // B differs from A: its token generation is already fixed
  const file = join(dirB, 'src/server.ts');
  await writeFile(file, (await readFile(file, 'utf8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));
  process.env['RECURRSIVE_ALLOWED_PATHS'] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  stopListening = onServerEvent((e) => events.push(e));
});

afterAll(async () => {
  stopListening();
  await app.close();
  await rm(dirA, { recursive: true, force: true });
  await rm(dirB, { recursive: true, force: true });
});

describe('several projects on one server', () => {
  it('runs one analysis at a time: a second project waits its turn, and the one running is not started twice', async () => {
    const first = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dirA } });
    expect(first.statusCode, first.body).toBe(202);
    const second = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dirB } });
    expect(second.statusCode, second.body).toBe(202);
    expect(second.json()).toMatchObject({ message: 'Analysis queued: 1 analysis runs before it.', status: { waiting: { ahead: 1 } } });
    const again = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dirA } });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'ANALYSIS_RUNNING' });
    expect(again.json().message).toContain(first.json().project.name);
    await waitWhile(() => projects.runningAnalysis() || projects.queued() > 0, 'projects.runningAnalysis() || projects.queued() > 0');
  });

  it('keeps each project\'s results apart, and asks which one when none is named', async () => {
    await analyze(dirA);
    await analyze(dirB);
    const list = (await get('/api/v1/projects')).json().data as Project[];
    A = list.find((p) => p.repository === dirA)!;
    B = list.find((p) => p.repository === dirB)!;
    expect(A && B).toBeTruthy();

    const a = await opportunityIds(A.id);
    const b = await opportunityIds(B.id);
    expect(a).not.toEqual(b);
    expect(a.length).toBe(b.length + 1); // B has no insecure token
    expect(await opportunityIds(A.slug)).toEqual(a); // by slug too

    // Not named: refused, naming the projects (no "most recent" that a push or a schedule could change)
    const unnamed = await get('/api/v1/opportunities');
    expect(unnamed.statusCode).toBe(400);
    expect(unnamed.json()).toMatchObject({ code: 'PROJECT_REQUIRED' });
    expect(unnamed.json().message).toContain(A.slug);
    expect(unnamed.json().message).toContain(B.slug);
    // The workspace's queue needs no project
    expect((await get('/api/v1/analysis/queue')).json().data).toEqual({ running: null, queued: 0, waiting: [] });

    const unknown = await get('/api/v1/opportunities?project=nope');
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'UNKNOWN_PROJECT' });
  });

  it('a project is named by its id or its slug in a path as in a query', async () => {
    const byId = await get(`/api/v1/projects/${A.id}`);
    expect(byId.statusCode).toBe(200);
    expect((await get(`/api/v1/projects/${A.slug}`)).json()).toEqual(byId.json());
    // what a project holds is read by naming it in the query, by either name
    for (const list of ['findings', 'opportunities']) {
      expect((await get(`/api/v1/${list}?project=${A.slug}`)).json(), list).toEqual((await get(`/api/v1/${list}?project=${A.id}`)).json());
    }
    expect((await get(`/api/v1/projects/${A.slug}`)).json().data.id).toBe(A.id);
    // An update by slug changes that project, and no other
    const described = await app.inject({ method: 'PUT', url: `/api/v1/projects/${B.slug}`, headers: auth, payload: { description: 'Named by its slug.' } });
    expect(described.statusCode, described.body).toBe(200);
    expect(described.json().data).toMatchObject({ id: B.id, description: 'Named by its slug.' });
    expect((await get(`/api/v1/projects/${A.id}`)).json().data.description).not.toBe('Named by its slug.');
    expect((await get('/api/v1/projects/nope')).statusCode).toBe(404);
  });

  it('names the project on every event, so dashboards and webhooks can tell them apart', () => {
    const started = events.filter((e) => e.type === 'analysis:complete').map((e) => e.project?.id);
    expect(started).toEqual(expect.arrayContaining([A.id, B.id]));
    expect(events.every((e) => e.project && typeof e.project.name === 'string')).toBe(true);
  });

  it('keeps decisions, outcomes and timelines per project', async () => {
    const target = (await get(`/api/v1/opportunities?limit=200&project=${A.id}`)).json().data
      .find((o: { tags: string[] }) => o.tags.includes('security.insecure-random-token'));
    for (const status of ['accepted', 'in_progress', 'implemented']) {
      expect((await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${target.id}?project=${A.id}`, headers: auth, payload: { status } })).statusCode).toBe(200);
    }
    // the same opportunity does not exist in B, whose view is untouched
    expect((await get(`/api/v1/opportunities/${target.id}?project=${B.id}`)).statusCode).toBe(404);

    const file = join(dirA, 'src/server.ts');
    await writeFile(file, (await readFile(file, 'utf8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));
    await analyze(dirA);

    const outcomesA = (await get(`/api/v1/outcomes?project=${A.id}`)).json().data as Array<{ kind: string }>;
    const outcomesB = (await get(`/api/v1/outcomes?project=${B.id}`)).json().data as Array<{ kind: string }>;
    expect(outcomesA.filter((o) => o.kind === 'validated')).toHaveLength(1);
    expect(outcomesB.filter((o) => o.kind === 'validated')).toHaveLength(0);

    const timelineA = (await get(`/api/v1/timeline?project=${A.id}`)).json().data;
    const timelineB = (await get(`/api/v1/timeline?project=${B.id}`)).json().data;
    expect(timelineA.snapshots.length).toBe(3); // the first test's run, then two
    expect(timelineB.snapshots.length).toBe(2); // the one that waited its turn in the first test, then one
  });

  it('reports on the selected project, and says of one never analyzed that it has no analysis', async () => {
    type Report = { project: { name: string }; findings: { total: number } };
    const reportA = JSON.parse((await get(`/api/v1/reports/json?project=${A.id}`)).body) as Report;
    const reportB = JSON.parse((await get(`/api/v1/reports/json?project=${B.slug}`)).body) as Report;
    expect(reportA.project.name).toBe(A.name);
    expect(reportB.project.name).toBe(B.name);
    expect(reportA.findings.total).toBe((await get(`/api/v1/findings?limit=500&project=${A.id}`)).json().total as number);
    expect(reportB.findings.total).toBe((await get(`/api/v1/findings?limit=500&project=${B.id}`)).json().total as number);

    // no report of a project that was never analyzed
    const empty = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'never analyzed', repository: join(tmpdir(), 'never-analyzed') } });
    const none = await get(`/api/v1/reports/json?project=${empty.json().data.id}`);
    expect(none.statusCode).toBe(404);
    expect(none.json().code).toBe('NO_ANALYSIS');
    // ...and no opportunity to decide on: the same answer, not a server error
    const decide = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/anything?project=${empty.json().data.id}`, headers: auth, payload: { status: 'accepted' } });
    expect(decide.statusCode, decide.body).toBe(404);
    expect(decide.json().code).toBe('NO_ANALYSIS');
  });

  it('gives the selected project\'s graph as a file, named as the project is', async () => {
    const graph = (await get(`/api/v1/graph/export/json?project=${A.id}`));
    expect(graph.statusCode, graph.body.slice(0, 300)).toBe(200);
    const stats = (await get(`/api/v1/graph/stats?project=${A.id}`)).json().data as { total_entities: number };
    const file = graph.json() as { project: string; entities: unknown[] };
    expect(file.entities).toHaveLength(stats.total_entities);
    expect(file.project).toBe(A.name);
    const other = (await get(`/api/v1/graph/export/json?project=${B.id}`)).json() as { project: string };
    expect(other.project).toBe(B.name);
  });

  it('several are analyzed by asking for each: each says where it stands in line, and a failure is on its project until one completes', async () => {
    const gone = await mkdtemp(join(tmpdir(), 'recurrsive-scope-gone-'));
    await writeFile(join(gone, 'a.ts'), 'export const a = 1;\n');
    const C = (await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'gone', repository: gone } })).json().data as Project;
    const ask = async (project: string) => (await app.inject({ method: 'POST', url: `/api/v1/analyze?project=${project}`, headers: auth })).json() as { project: { id: string }; status: { waiting: { ahead: number } | null } };
    const asked = [await ask(A.slug), await ask(B.id), await ask(C.slug)];
    expect(asked.map((r) => r.project.id)).toEqual([A.id, B.id, C.id]);
    expect(asked[2]!.status.waiting).not.toBeNull();
    await rm(gone, { recursive: true, force: true }); // before its turn comes
    await eventually(async () => {
      const queue = (await get('/api/v1/analysis/queue')).json().data;
      return (!queue.running && queue.queued === 0) || undefined;
    }, 'the line to empty');
    type Shown = Project & { lastFailure: { at: string; error: string } | null };
    const shown = async (id: string) => (await get(`/api/v1/projects/${id}`)).json().data as Shown;
    expect((await shown(A.id)).lastFailure).toBeNull();
    expect((await shown(B.id)).lastFailure).toBeNull();
    expect((await shown(C.id)).lastFailure).toMatchObject({ at: expect.any(String), error: expect.stringMatching(/./) });
    // No project was added for A or B: they were found, not registered again
    expect(((await get('/api/v1/projects')).json().data as Project[]).filter((p) => p.repository === dirA)).toHaveLength(1);
    await mkdir(gone, { recursive: true });
    await writeFile(join(gone, 'a.ts'), 'export const a = 1;\n');
    await ask(C.slug);
    await eventually(async () => ((await shown(C.id)).lastFailure === null) || undefined, 'the failure to be over');
    await app.inject({ method: 'DELETE', url: `/api/v1/projects/${C.id}`, headers: auth });
    await rm(gone, { recursive: true, force: true });
  });

  it('judges each project by its own gate, and searches the selected project', async () => {
    const gateA = (await get(`/api/v1/gate?project=${A.id}`)).json().data as { open: number; failing: Array<{ id: string }> };
    const gateB = (await get(`/api/v1/gate?project=${B.slug}`)).json().data as { open: number; failing: Array<{ id: string }> };
    expect(gateB.open).toBe((await opportunityIds(B.id)).length);
    expect(gateA.failing.map((h) => h.id)).not.toEqual([]);
    // Each is judged on its own opportunities
    const ofB = new Set(await opportunityIds(B.id));
    expect(gateB.failing.every((h) => ofB.has(h.id))).toBe(true);

    const search = await get(`/api/v1/search?q=token&project=${A.id}`);
    expect(search.statusCode).toBe(200);
    expect(search.json().data.length).toBeGreaterThan(0);
  });

  it('an opportunity is found by what the rest of the world calls it, which its title need not say', async () => {
    const { data } = (await get(`/api/v1/opportunities?project=${A.id}`)).json() as { data: Array<{ id: string; title: string; problem: string; known_as: Array<{ name: string }> }> };
    const told = data.flatMap((o) => o.known_as.map(({ name }) => ({ o, name }))).filter(({ o, name }) => !`${o.title} ${o.problem}`.toLowerCase().includes(name.toLowerCase()));
    expect(told.length).toBeGreaterThan(0);
    for (const { o, name } of told) {
      const found = (await get(`/api/v1/search?q=${encodeURIComponent(name)}&scope=opportunities&project=${A.id}`)).json() as { data: Array<{ id: string; match: string }> };
      expect(found.data.map((r) => r.id), name).toContain(o.id);
    }
  });

  it('after a restart, serves every project from what was stored', async () => {
    const a = await opportunityIds(A.id);
    const b = await opportunityIds(B.id);
    await projects.closeAll(); // what a restart loses: everything in memory
    expect(await opportunityIds(A.id)).toEqual(a);
    expect(await opportunityIds(B.id)).toEqual(b);
  });

  it('a history the store cannot read fails the request, and is never taken for an empty one and saved over', async () => {
    const { store } = await import('../store.js');
    const runs = async () => (await get(`/api/v1/analysis/history?project=${A.id}`)).json().data as Array<{ id: string }>;
    const before = await runs();
    expect(before.length).toBeGreaterThan(0);
    await projects.closeAll();
    const read = store.get.bind(store);
    // Only the store's own answer is replaced: what a database that is away for a moment does
    store.get = async <T>(table: string, id: string): Promise<T | null> => {
      if (table === 'analysis_history') throw new Error('connection reset');
      return read<T>(table, id);
    };
    try {
      expect((await get(`/api/v1/analysis/history?project=${A.id}`)).statusCode).toBe(500);
    } finally {
      store.get = read;
    }
    expect(await runs()).toEqual(before);
  });

  it('says that a project is to be named on every route that reads one, never that something failed', async () => {
    interface Operation { parameters?: Array<{ in: string; name: string; required?: boolean; schema?: { type?: string; enum?: string[] } }> }
    const { paths } = (await get('/api/v1/openapi.json')).json() as { paths: Record<string, Record<string, Operation>> };
    const answers: Array<{ path: string; status: number; code?: string; message?: string }> = [];
    for (const [path, { get: read }] of Object.entries(paths)) {
      if (!read) continue;
      const query = (read.parameters ?? []).filter((p) => p.in === 'query' && p.required).map((p) => `${p.name}=${p.schema?.enum?.[0] ?? (p.schema?.type === 'integer' ? 1 : 'x')}`).join('&');
      const res = await get(`${path.replace(/\{\w+\}/g, 'x')}${query ? `?${query}` : ''}`);
      const said = res.headers['content-type']?.toString().startsWith('application/json') ? (res.json() as { code?: string; message?: string }) : {};
      answers.push({ path, status: res.statusCode, ...(said.code ? { code: said.code } : {}), ...(said.message ? { message: said.message } : {}) });
    }
    expect(answers.filter((a) => a.status >= 500)).toEqual([]);
    const asked = answers.filter((a) => a.code === 'PROJECT_REQUIRED');
    expect(asked.map((a) => a.path)).toEqual(expect.arrayContaining(['/api/v1/search', '/api/v1/opportunities', '/api/v1/graph/entities']));
    for (const { path, status, message } of asked) {
      expect(status, path).toBe(400);
      expect(message, path).toMatch(/^This server has \d+ projects \(.+\): name the one to read with \?project=<slug>\.$/);
    }
  });

  it('refuses duplicate repositories, taken slugs and credentials in URLs', async () => {
    const dup = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'again', repository: dirA } });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'PROJECT_EXISTS', project: { id: A.id } });
    const slug = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'x', repository: join(tmpdir(), 'other'), slug: A.slug } });
    expect(slug.json().code).toBe('SLUG_TAKEN');
    const creds = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'x', repository: 'https://user:secret@git.example.com/x.git' } });
    expect(creds.statusCode).toBe(400);
    const moved = await app.inject({ method: 'PUT', url: `/api/v1/projects/${A.id}`, headers: auth, payload: { repository: join(tmpdir(), 'elsewhere') } });
    expect(moved.json().code).toBe('REPOSITORY_ANALYSED');
    // Editing a project never makes it a second project of a repository that is one already
    const fresh = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'not yet analyzed', repository: join(tmpdir(), 'not-yet-analyzed') } });
    expect(fresh.statusCode, fresh.body).toBe(201);
    const same = await app.inject({ method: 'PUT', url: `/api/v1/projects/${fresh.json().data.id}`, headers: auth, payload: { repository: dirA } });
    expect(same.statusCode, same.body).toBe(409);
    expect(same.json()).toMatchObject({ code: 'PROJECT_EXISTS', project: { id: A.id } });
    const renamed = await app.inject({ method: 'PUT', url: `/api/v1/projects/${fresh.json().data.id}`, headers: auth, payload: { name: 'renamed' } });
    expect(renamed.statusCode, renamed.body).toBe(200);
  });

  it('deletes a project with everything recorded about it; a server left with one project reads it unnamed', async () => {
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${A.id}`, headers: auth })).statusCode).toBe(204);
    expect((await get(`/api/v1/opportunities?project=${A.id}`)).statusCode).toBe(404);
    const others = ((await get('/api/v1/projects')).json().data as Project[]).filter((p) => p.id !== B.id);
    for (const p of others) expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${p.id}`, headers: auth })).statusCode).toBe(204);
    expect(await opportunityIds()).toEqual(await opportunityIds(B.id)); // the only project
    // Every row of the store read, whatever its table: a new table that keeps something of a project is held to it too.
    // The logs are the exception the privacy page names: newer entries replace theirs
    const { store } = await import('../store.js');
    const copy = join(dirB, 'store-copy.db');
    expect(await store.backupTo(copy)).toBe(true);
    const db = new Database(copy, { readonly: true });
    const rows = db.prepare('SELECT * FROM kv_store').all().map((row) => Object.values(row as Record<string, unknown>).map(String));
    db.close();
    const LOGS = ['audit_events', 'audit_reads', 'batches', 'webhook_deliveries', 'push_deliveries', 'notifications'];
    const naming = (project: Project, where: string) => [...new Set(rows.filter((row) => !LOGS.some((log) => row.includes(log)) && row.some((value) => value.includes(project.id) || value.includes(where))).map((row) => row[0]))].sort();
    expect(naming(B, dirB)).toEqual(expect.arrayContaining(['analysis_cache', 'analysis_history', 'projects'])); // it would be seen
    expect(naming(A, dirA)).toEqual([]);
  });
});
