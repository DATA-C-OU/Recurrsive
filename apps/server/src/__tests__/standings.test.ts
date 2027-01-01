/**
 * Where each project stands, in the list of projects: what its own inbox and
 * gate say, at once after a decision, first the one that needs someone most;
 * and what is kept of it when the engine changes or the project goes. On the
 * real server, engine and store.
 */

import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { ProjectInbox, ProjectStanding } from '#engine';
import { createServer } from '../index.js';
import type { ProjectRecord } from '../project-records.js';
import { projects } from '../project-states.js';
import { refreshStandings, STANDINGS } from '../standings.js';
import { store } from '../store.js';
import { eventually } from './helpers/eventually.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const auth = { authorization: `Bearer ${(await signIn('admin', 'standings-admin')).token}` };

interface Listed { id: string; name: string; standing: ProjectStanding | null; commit: string | null }
let app: FastifyInstance;
let work = '';
let busy: Listed;
let calm: Listed;
let head = '';

const get = async (url: string) => (await app.inject({ method: 'GET', url, headers: auth })).json().data;
const listed = (): Promise<Listed[]> => get('/api/v1/projects');
const one = async (id: string): Promise<Listed> => (await listed()).find((p) => p.id === id)!;

async function analyze(path: string): Promise<Listed> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path } });
  expect(res.statusCode, res.body).toBe(202);
  const { id } = res.json().project as { id: string };
  await eventually(async () => {
    const s = await get(`/api/v1/analysis/status?project=${id}`);
    if (s.phase === 'error') throw new Error(s.error);
    return (s.phase === 'complete' && !s.running) || undefined;
  }, 'the analysis to finish');
  return one(id);
}

/** What a project's own pages say, in the list's shape. */
async function ownWords(id: string) {
  const inbox: ProjectInbox = await get(`/api/v1/inbox?project=${id}`);
  const gate = await get(`/api/v1/gate?project=${id}`);
  return { verdict: gate.verdict, summary: gate.summary, open: inbox.open, next: inbox.next?.id, asks: inbox.sections.filter((s) => s.items.some((i) => i.action)).map((s) => [s.key, s.items.length]) };
}
const listWords = ({ standing }: Listed) => ({ verdict: standing!.gate.verdict, summary: standing!.gate.summary, open: standing!.open, next: standing!.next?.id, asks: standing!.asks.map((s) => [s.key, s.count]) });

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'standings-'));
  await cp(FIXTURE, join(work, 'zeta'), { recursive: true });
  await mkdir(join(work, 'alpha/src'), { recursive: true });
  await writeFile(join(work, 'alpha/src/sum.ts'), 'export const sum = (a: number, b: number): number => a + b;\nconsole.log(sum(1, 2));\n');
  const git = (...args: string[]) => execFileSync('git', ['-C', join(work, 'alpha'), '-c', 'user.name=A', '-c', 'user.email=a@example.test', ...args], { encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'a sum');
  head = git('rev-parse', 'HEAD');
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  busy = await analyze(join(work, 'zeta'));
  calm = await analyze(join(work, 'alpha'));
});

afterAll(async () => {
  await app.close();
  await rm(work, { recursive: true, force: true });
});

describe('where each project stands', () => {
  it('is what its own inbox and gate say', async () => {
    for (const { id } of [busy, calm]) expect(listWords(await one(id))).toEqual(await ownWords(id));
    expect(busy.standing!.gate.verdict).toBe('fail');
    expect(busy.standing!.summary).toMatch(/^Fails the gate: \d+ to clear for the gate/);
    expect(calm.standing!.gate.verdict).toBe('pass');
    expect((await get(`/api/v1/projects/${busy.id}`)).standing).toEqual(busy.standing);
  });

  it('puts first the project that needs someone most: one that fails its gate, one never analyzed, one that passes', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'beta', repository: join(work, 'beta') } });
    expect(created.json().data.standing).toBeNull();
    expect((await listed()).map((p) => p.name)).toEqual(['zeta', 'beta', 'alpha']);
  });

  it('follows a decision at once, and its undoing', async () => {
    const before = await one(busy.id);
    const id = before.standing!.next!.id;
    const decided = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${busy.id}`, headers: auth, payload: { status: 'rejected', reason: 'not worth it here' } });
    expect(decided.statusCode, decided.body).toBe(200);
    const after = await one(busy.id);
    expect(after.standing!.open).toBe(before.standing!.open - 1);
    expect(after.standing!.next?.id).not.toBe(id);
    expect(listWords(after)).toEqual(await ownWords(busy.id));
    const undone = await app.inject({ method: 'POST', url: `/api/v1/opportunities/decisions/undo?project=${busy.id}`, headers: auth, payload: { ids: [id] } });
    expect(undone.statusCode, undone.body).toBe(200);
    expect((await one(busy.id)).standing).toEqual(before.standing);
  });

  it('and what each rule found in them are what the list of rules says, and follow a decision', async () => {
    type Found = { project: { id: string; name: string }; opportunity: string; state: string; places: number };
    const rules = async () => (await get('/api/v1/rules')) as unknown as Array<{ id: string; found: Found[] }>;
    const said = async (projectId: string) => (await rules()).flatMap((r) => r.found.filter((f) => f.project.id === projectId).map((f) => [r.id, f.opportunity, f.state, f.places])).sort();
    const own = async (projectId: string) => ((await get(`/api/v1/opportunities?project=${projectId}&limit=200`)) as unknown as Array<{ id: string; tags: string[]; locations: unknown[] }>)
      .map((o) => [o.tags[0], o.id, 'open', o.locations.length]).sort();
    for (const { id } of [busy, calm]) expect(await said(id)).toEqual(await own(id));
    expect((await said(busy.id)).length).toBeGreaterThan(1);

    const [, id] = (await said(busy.id))[0]!;
    const state = async () => (await said(busy.id)).find((f) => f[1] === id)![2];
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${busy.id}`, headers: auth, payload: { status: 'rejected', reason: 'wrong here', false_positive: true } });
    expect(await state()).toBe('false_positive');
    await app.inject({ method: 'POST', url: `/api/v1/opportunities/decisions/undo?project=${busy.id}`, headers: auth, payload: { ids: [id] } });
    expect(await state()).toBe('open');
  });

  it('and what was decided, for the list of connections, which opens no project', async () => {
    const opens = vi.spyOn(projects, 'stateOf');
    const withheld = async () => {
      const rows = (await app.inject({ url: '/api/v1/connections', headers: auth })).json().data.projects as Array<{ project_id: string; issues: { to_open: number; withheld: number } }>;
      const { to_open, withheld: kept } = rows.find((r) => r.project_id === busy.id)!.issues;
      return to_open + kept;
    };
    const before = await withheld();
    expect(opens).not.toHaveBeenCalled();
    opens.mockRestore();
    const id = ((await app.inject({ url: `/api/v1/opportunities?limit=200&project=${busy.id}`, headers: auth })).json().data as Array<{ id: string; status: string }>).find((o) => o.status === 'proposed')!.id;
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${busy.id}`, headers: auth, payload: { status: 'accepted' } });
    expect(await withheld()).toBe(before + 1);
    // One kept before decisions were: read again when the server starts
    const [[path, kept]] = (await store.entries<{ decided?: unknown }>(STANDINGS)).filter(([key]) => key.endsWith('zeta')) as [[string, { decided?: unknown }]];
    const { decided: _decided, ...older } = kept;
    await store.set(STANDINGS, path, older);
    expect(await withheld()).toBe(0);
    await refreshStandings();
    expect(await withheld()).toBe(before + 1);
    await app.inject({ method: 'POST', url: `/api/v1/opportunities/decisions/undo?project=${busy.id}`, headers: auth, payload: { ids: [id] } });
  });

  it('made by another version of the engine is not shown, and is read again from the results when the server starts', async () => {
    const [[path, kept]] = (await store.entries<{ madeBy: string; standing: ProjectStanding }>(STANDINGS)).filter(([key]) => key.endsWith('zeta')) as [[string, { engineVersion: string; standing: ProjectStanding }]];
    await store.set(STANDINGS, path, { madeBy: 'an earlier one', standing: { ...kept.standing, summary: 'as it was read then' } });
    expect((await one(busy.id)).standing).toBeNull();
    await refreshStandings();
    expect((await one(busy.id)).standing).toEqual(kept.standing);
  });

  it('comes with the commit it was analyzed at, read from the results for a project analyzed before that was kept', async () => {
    expect([busy.commit, calm.commit]).toEqual([null, head]);
    const { commit: _commit, ...before } = (await store.get<ProjectRecord>('projects', calm.id))!;
    await store.set('projects', calm.id, before);
    expect((await one(calm.id)).commit).toBeNull();
    await refreshStandings();
    expect(await one(calm.id)).toEqual(calm);
  });

  it('goes with the project', async () => {
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${busy.id}`, headers: auth })).statusCode).toBeLessThan(300);
    expect((await store.entries(STANDINGS)).map(([key]) => key).filter((key) => key.endsWith('zeta'))).toEqual([]);
  });
});
