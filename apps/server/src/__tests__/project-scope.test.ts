/**
 * Several repositories on one server, on the real server and engine (no
 * mocks): each project keeps its own results, decisions, outcomes and
 * timeline; `?project=` names one, and without it a server with several
 * projects refuses (naming them) rather than pick one; one analysis runs at
 * a time; and the routes that need an analysis (exports, the gate,
 * snapshots, search) work on the named project.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { onServerEvent, type WSEvent } from '../state.js';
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

  it('exports the selected project, stores the content, applies filters and quotes CSV', async () => {
    const findings = (await get(`/api/v1/findings?limit=500&project=${A.id}`)).json().data as Array<{ severity: string }>;
    const severity = findings[0]!.severity;
    const expected = findings.filter((f) => f.severity === severity).length;

    const created = await app.inject({
      method: 'POST', url: `/api/v1/export?project=${A.id}`, headers: auth,
      payload: { format: 'csv', scope: 'findings', filters: { severity } },
    });
    expect(created.statusCode, created.body).toBe(201);
    const record = created.json().data;
    expect(record).toMatchObject({ record_count: expected, project: { id: A.id } });

    const download = await get(record.download_url);
    expect(download.statusCode).toBe(200);
    const rows = download.body.trim().split('\r\n');
    expect(rows[0]).toBe('id,title,severity,category,rule,confidence,location,occurrences');
    expect(rows).toHaveLength(expected + 1);
    // every row has 8 cells once quoted commas are respected
    for (const row of rows.slice(1)) expect(row.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.filter((c) => c !== '').length).toBe(8);

    // what was exported does not change when the project is analyzed again
    await analyze(dirA);
    expect((await get(record.download_url)).body).toBe(download.body);

    const history = (await get('/api/v1/export/history')).json().data as Array<{ export_id: string }>;
    expect(history.map((h) => h.export_id)).toContain(record.export_id);

    // nothing to export from a project that was never analyzed
    const empty = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'never analyzed', repository: join(tmpdir(), 'never-analyzed') } });
    const none = await app.inject({ method: 'POST', url: `/api/v1/export?project=${empty.json().data.id}`, headers: auth, payload: { format: 'json', scope: 'all' } });
    expect(none.statusCode).toBe(404);
    expect(none.json().code).toBe('NO_ANALYSIS');
    // ...and no opportunity to decide on: the same answer, not a server error
    const decide = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/anything?project=${empty.json().data.id}`, headers: auth, payload: { status: 'accepted' } });
    expect(decide.statusCode, decide.body).toBe(404);
    expect(decide.json().code).toBe('NO_ANALYSIS');
  });

  it('a SARIF export is the open opportunities, and says so', async () => {
    const res = await get(`/api/v1/opportunities?limit=200&status=open&project=${A.id}`);
    const opportunities = (res.json().data as unknown[]).length;
    // Closed ones are not in it, and not counted in it
    expect(opportunities).toBeLessThan((await opportunityIds(A.id)).length);
    const sarif = await app.inject({ method: 'POST', url: `/api/v1/export?project=${A.id}`, headers: auth, payload: { format: 'sarif', scope: 'all' } });
    expect(sarif.statusCode, sarif.body).toBe(201);
    expect(sarif.json().data).toMatchObject({ format: 'sarif', scope: 'opportunities', record_count: opportunities });
    const log = JSON.parse((await get(sarif.json().data.download_url)).body) as { version: string; runs: Array<{ results: unknown[] }> };
    expect(log.version).toBe('2.1.0');
    expect(log.runs[0]!.results.length).toBeGreaterThanOrEqual(opportunities);

    for (const scope of ['health', 'findings']) {
      const refused = await app.inject({ method: 'POST', url: `/api/v1/export?project=${A.id}`, headers: auth, payload: { format: 'sarif', scope } });
      expect(refused.statusCode, refused.body).toBe(400);
      expect(refused.json().message).toContain('SARIF holds opportunities');
    }
  });

  it('exports the system map as CSV a spreadsheet reads as data: quoted, and never as a formula', async () => {
    const res = await get(`/api/v1/export/graph/csv?project=${A.id}`);
    expect(res.statusCode, res.body).toBe(200);
    const [entities, relationships] = res.body.split('\r\n\r\n') as [string, string];
    expect(entities.split('\r\n')[0]).toBe('kind,id,name,type,qualified_name');
    expect(relationships.split('\r\n')[0]).toBe('kind,id,source_id,target_id,type');
    const cells = (row: string) => row.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.filter((c) => c !== '').length;
    for (const row of entities.trim().split('\r\n')) expect(cells(row), row).toBe(5);
    for (const row of relationships.trim().split('\r\n')) expect(cells(row), row).toBe(5);
    // No cell opens with a character a spreadsheet takes for a formula
    for (const row of res.body.split('\r\n')) {
      for (const cell of row.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []) expect(cell.replace(/^"/, '')).not.toMatch(/^[=+\-@]/);
    }
  });

  it('a batch takes projects by slug or ID, and records what each analysis found', async () => {
    const started = await app.inject({ method: 'POST', url: '/api/v1/batch/analyze', headers: auth, payload: { projects: [A.slug, B.id, join(tmpdir(), 'recurrsive-no-such-dir')] } });
    expect(started.statusCode, started.body).toBe(202);
    const id = started.json().data.batch_id as string;
    let batch: { status: string; completed_at: string | null; projects: Array<Record<string, unknown>> } | undefined;
    await eventually(async () => {
      batch = (await get(`/api/v1/batch/status/${id}`)).json().data;
      if (batch!.completed_at) return true;
    }, 'the batch to finish');
    expect(batch!.status).toBe('partial');
    expect(batch!.projects[0]).toMatchObject({ target: A.slug, status: 'completed', project: { id: A.id, slug: A.slug, name: A.name } });
    expect(batch!.projects[0]!['opportunities_count']).toBe((await opportunityIds(A.id)).length);
    expect(batch!.projects[0]!['findings_count']).toBe(((await get(`/api/v1/findings?limit=500&project=${A.id}`)).json().total as number));
    expect(batch!.projects[1]).toMatchObject({ target: B.id, status: 'completed', project: { id: B.id } });
    expect(batch!.projects[2]).toMatchObject({ status: 'failed' });
    expect(batch!.projects[2]).not.toHaveProperty('findings_count');
    // No project was added for A or B: they were found, not registered again
    const all = (await get('/api/v1/projects')).json().data as Project[];
    expect(all.filter((p) => p.repository === dirA)).toHaveLength(1);

    const twice = await app.inject({ method: 'POST', url: '/api/v1/batch/analyze', headers: auth, payload: { projects: [A.slug, A.slug] } });
    expect(twice.statusCode).toBe(400);
    expect(twice.json().message).toContain('listed more than once');
  });

  it('judges each project by its own gate, exports snapshots and searches the selected project', async () => {
    const gateA = (await get(`/api/v1/gate?project=${A.id}`)).json().data as { open: number; failing: Array<{ id: string }> };
    const gateB = (await get(`/api/v1/gate?project=${B.slug}`)).json().data as { open: number; failing: Array<{ id: string }> };
    expect(gateB.open).toBe((await opportunityIds(B.id)).length);
    expect(gateA.failing.map((h) => h.id)).not.toEqual([]);
    // Each is judged on its own opportunities
    const ofB = new Set(await opportunityIds(B.id));
    expect(gateB.failing.every((h) => ofB.has(h.id))).toBe(true);

    const snapshot = await get(`/api/v1/snapshots/export?project=${A.id}`);
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json().entities.length).toBeGreaterThan(0);

    const invalid = await app.inject({
      method: 'POST', url: `/api/v1/snapshots/import?project=${A.id}`, headers: auth,
      payload: { entities: [{ id: 'not-a-uuid', type: 'nonsense' }], relationships: [] },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().message).toContain('entities[0]');

    const search = await get(`/api/v1/search?q=token&project=${A.id}`);
    expect(search.statusCode).toBe(200);
    expect(search.json().data.length).toBeGreaterThan(0);
  });

  it('after a restart, serves every project from what was stored', async () => {
    const a = await opportunityIds(A.id);
    const b = await opportunityIds(B.id);
    await projects.closeAll(); // what a restart loses: everything in memory
    expect(await opportunityIds(A.id)).toEqual(a);
    expect(await opportunityIds(B.id)).toEqual(b);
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
    const { store } = await import('../store.js');
    expect(await store.has('analysis_cache', dirA)).toBe(false);
    expect((await store.all<{ project?: string }>('outcomes')).some((o) => o.project === dirA)).toBe(false);
  });
});
