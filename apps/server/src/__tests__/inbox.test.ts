/**
 * What to do now, through the real server and engine (no mocks): a copy of
 * the engine's sample app is analyzed through the API, and
 * `GET /api/v1/inbox` puts its opportunities where they belong. Covers:
 * nothing before an analysis, what fails the gate first, a decision moving
 * an opportunity at once, a verified fix told until the next analysis, and
 * one that comes back standing first, a restart included.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { GateVerdict } from '#core';
import type { ProjectInbox } from '#engine';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const TOKEN = 'Math.random().toString(36)';

let app: FastifyInstance;
let dir = '';
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'inbox-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'inbox-viewer')).token}` };

const get = async (url: string, headers = admin) => app.inject({ method: 'GET', url, headers });
const inbox = async (): Promise<ProjectInbox & { analyzed_at: string }> => (await get(`/api/v1/inbox?project=${projectId}`)).json().data;
const where = async (id: string) => (await inbox()).sections.find((s) => s.items.some((i) => i.id === id))?.key;

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  projectId = (res.json().project as { id: string }).id;
  await eventually(async () => {
    const s = (await get(`/api/v1/analysis/status?project=${projectId}`)).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

async function decide(id: string, status: string): Promise<void> {
  const res = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${projectId}`, headers: admin, payload: { status } });
  expect(res.statusCode, res.body).toBe(200);
}

async function rewrite(from: string, to: string): Promise<void> {
  const file = join(dir, 'src', 'server.ts');
  const source = await readFile(file, 'utf-8');
  expect(source).toContain(from);
  await writeFile(file, source.replace(from, to));
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'inbox-server-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
  delete process.env[PRODUCT.setting('ALLOWED_PATHS')];
});

describe('GET /api/v1/inbox', () => {
  it('has nothing to say before an analysis, and is not for the signed-out', async () => {
    const none = await get('/api/v1/inbox');
    expect(none.statusCode).toBe(404);
    expect(none.json()).toMatchObject({ code: 'NO_ANALYSIS' });
    expect((await app.inject({ method: 'GET', url: '/api/v1/inbox' })).statusCode).toBe(401);
  });

  it('puts what the gate fails on first and names the one thing to do next, each opportunity once', async () => {
    await analyze();
    const now = await inbox();
    const gate = (await get(`/api/v1/gate?project=${projectId}`)).json().data as GateVerdict & { summary: string };
    expect(now.gate).toEqual({ verdict: 'fail', summary: gate.summary, not_judged: [] });
    expect(now.sections[0]).toMatchObject({ key: 'fails_gate', title: 'Fails the gate' });
    expect(now.sections[0]!.items.map((i) => i.id)).toEqual(gate.failing.map((h) => h.id));
    expect(now.next).toEqual(now.sections[0]!.items[0]);
    expect(now.next!.why).toMatch(/^The gate fails at "critical" or above\. Rank 1 of \d+: /);
    // What is as severe as what fails, and was there when first found, says why it does not fail
    const held = now.sections.flatMap((s) => s.items).filter((i) => gate.held.some((h) => h.id === i.id));
    expect(held.length).toBeGreaterThan(1);
    for (const item of held) expect(item.why).toMatch(/^Nobody has decided on it yet\. It was there when it was first found, so the gate holds it where it is: it fails once the code adds to it\. /);
    const ids = now.sections.flatMap((s) => s.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(gate.open);
    // Anyone who may read the project may read it
    expect((await get(`/api/v1/inbox?project=${projectId}`, viewer)).json().data).toEqual(now);
  });

  it('a decision moves an opportunity at once; its fix is told as verified, and that it came back stands first', async () => {
    const all = (await inbox()).sections.flatMap((s) => s.items);
    const token = all.find((i) => i.title === 'Tokens from a predictable random source') ?? all.find((i) => /random/i.test(i.title))!;
    const before = await where(token.id);
    await decide(token.id, 'accepted');
    // Accepted, it still fails the gate when it did: the first section it fits
    expect(await where(token.id)).toBe(before === 'fails_gate' ? 'fails_gate' : 'to_fix');

    await rewrite(TOKEN, 'crypto.randomUUID()');
    await analyze();
    expect(await where(token.id)).toBe('verified');
    // The analysis after no longer has news of it
    await analyze();
    expect(await where(token.id)).toBeUndefined();

    await rewrite('crypto.randomUUID()', TOKEN);
    await analyze();
    const back = await inbox();
    expect(back.sections[0]!.key).toBe('came_back');
    expect(back.next).toMatchObject({ id: token.id, action: 'decide' });
    expect(back.next!.why).toMatch(/^Regressed on \d{4}-\d{2}-\d{2}: 1 occurrence after being validated\.$/);
    // Kept with the project: a restart, and an analysis that finds it again, change nothing
    await projects.closeAll();
    expect(await inbox()).toEqual(back);
    await analyze();
    expect(await where(token.id)).toBe('came_back');
    await decide(token.id, 'accepted');
    expect(await where(token.id)).not.toBe('came_back');
  }, 60_000);
});
