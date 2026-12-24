/**
 * A person's decisions on an opportunity, on the real server, engine and a
 * real git server: "validated" is never set by hand (only re-analysis
 * validates), a rejection says whether the finding is a false positive (and
 * only a rejection can), the answer recalibrates the rule, and every page
 * that reads the project's opportunities sees the decision.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { onServerEvent, type WSEvent } from '../events/bus.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const RULE = 'security.insecure-random-token';
let app: FastifyInstance;
let git: GitServer;
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'decide-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'decide-viewer')).token}` };

type Opp = { id: string; status: string; tags: string[]; false_positive?: boolean; confidence: number };

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  projectId = res.json().project.id;
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
}
async function target(): Promise<Opp> {
  const list = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Opp[];
  return list.find((o) => o.tags.includes(RULE))!;
}
const patch = (id: string, payload: Record<string, unknown>) =>
  app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${id}?project=${projectId}`, headers: admin, payload });

beforeAll(async () => {
  git = await startGitServer({
    'src/token.ts': 'export const resetToken = Math.random().toString(36);\n',
    'src/run.ts': 'export function run(code: string) { return eval(code); }\n',
    'package.json': JSON.stringify({ name: 'decided-app', private: true }),
  });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await git.close();
});

describe('decisions', () => {
  it('"validated" is never set by hand, at any status', async () => {
    await analyze();
    const o = await target();
    const res = await patch(o.id, { status: 'validated' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/set by re-analysis/);
    for (const status of ['accepted', 'in_progress', 'implemented']) expect((await patch(o.id, { status })).statusCode).toBe(200);
    expect((await patch(o.id, { status: 'validated' })).statusCode).toBe(400);
    expect((await target()).status).toBe('implemented');
    // marked implemented by mistake: back to in progress, then rejected
    expect((await patch(o.id, { status: 'in_progress' })).statusCode).toBe(200);
  });

  it('only a rejection says whether it is a false positive; the answer is kept and seen on every page', async () => {
    const o = await target();
    const wrong = await patch(o.id, { status: 'archived', false_positive: true });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().message).toMatch(/"rejected" only/);

    const res = await patch(o.id, { status: 'rejected', reason: 'test fixture, not a token', false_positive: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data).toMatchObject({ status: 'rejected', false_positive: true });

    // closed: not in the open list, in the closed one
    const list = async (status: string) => (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&status=${status}&project=${projectId}`, headers: admin })).json().data as Opp[];
    expect((await list('open')).some((x) => x.id === o.id)).toBe(false);
    expect((await list('closed')).find((x) => x.id === o.id)).toMatchObject({ status: 'rejected' });
    expect((await app.inject({ method: 'GET', url: `/api/v1/opportunities?status=finished&project=${projectId}`, headers: admin })).statusCode).toBe(400);
  });

  it('one decision is recorded on several at once, each told and audited as its own; undone, each is as it was', async () => {
    const list = async () => (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Array<Opp & { updated_at: string; decision_reason?: string }>;
    const post = (path: string, payload: Record<string, unknown>, headers = admin) => app.inject({ method: 'POST', url: `/api/v1/opportunities/decisions${path}?project=${projectId}`, headers, payload });
    const before = await list();
    const open = before.filter((o) => o.status === 'proposed').map((o) => o.id);
    const closed = before.find((o) => o.status === 'rejected')!.id;
    expect(open.length).toBeGreaterThan(1);

    const heard: WSEvent[] = [];
    const stop = onServerEvent((e) => heard.push(e));
    const res = await post('', { ids: [...open, closed, 'no-such-one', open[0]], status: 'accepted', reason: 'this sprint' });
    stop();
    expect(res.statusCode, res.body).toBe(200);
    const { changed, refused } = res.json().data as { changed: Array<Opp & { ranking: unknown }>; refused: Array<{ id: string; message: string }> };
    expect(changed.map((o) => [o.id, o.status])).toEqual(open.map((id) => [id, 'accepted']));
    expect(changed[0]!.ranking).toBeDefined();
    expect(refused.map((r) => r.id)).toEqual([closed, 'no-such-one']);
    expect(refused[0]!.message).toContain('Allowed transitions: proposed');
    expect(heard.filter((e) => e.type === 'opportunity:updated').map((e) => e.data['id'])).toEqual(open);

    // The trail has an event for each, by its id
    await vi.waitFor(async () => {
      const events = (await app.inject({ method: 'GET', url: '/api/v1/audit?kind=changes&limit=100', headers: admin })).json().data as Array<{ url: string; resourceId?: string }>;
      expect(events.filter((e) => e.url.includes('/opportunities/decisions')).map((e) => e.resourceId).sort()).toEqual([...open].sort());
    });

    expect((await post('', { ids: open, status: 'validated' })).statusCode).toBe(400);
    expect((await post('', { ids: [], status: 'accepted' })).statusCode).toBe(400);
    expect((await post('', { ids: open, status: 'accepted' }, viewer)).statusCode).toBe(403);
    expect((await post('/undo', { ids: open }, viewer)).statusCode).toBe(403);

    // Kept with the project: undone after a restart too
    await projects.closeAll();
    const undone = await post('/undo', { ids: open });
    expect(undone.json().data.refused).toEqual([]);
    const then = ({ updated_at: _at, ...o }: Opp & { updated_at: string }) => o;
    expect((await list()).map(then)).toEqual(before.map(then));
    expect((await post('/undo', { ids: open })).json().data.refused).toHaveLength(open.length);
  });

  it('a false-positive rejection lowers the rule\'s confidence at the next analysis', async () => {
    const before = await target();
    await analyze();
    const after = await target();
    expect(after).toMatchObject({ id: before.id, status: 'rejected', false_positive: true });
    expect(after.confidence).toBeLessThan(before.confidence);
  });

  it('one made while the project is being analyzed again stands: the run judges it, and never writes over it', async () => {
    const list = async () => (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Opp[];
    const [first, second] = (await list()).filter((o) => o.status === 'proposed');
    expect(first && second, 'two opportunities nobody decided on').toBeTruthy();
    // As late in a run as anything is said of it before it ends: what it began from was read long before
    const answers: Array<Promise<{ statusCode: number }>> = [];
    const off = onServerEvent((e: WSEvent) => {
      if (answers.length > 0 || e.type !== 'analysis:progress' || (e.data as { stage?: string }).stage !== 'opportunities') return;
      answers.push(patch(first!.id, { status: 'accepted' }), patch(second!.id, { status: 'rejected', reason: 'known, and wanted' }));
    });
    try {
      await analyze();
    } finally {
      off();
    }
    expect((await Promise.all(answers)).map((r) => r.statusCode)).toEqual([200, 200]);
    const now = new Map((await list()).map((o) => [o.id, o]));
    expect(now.get(first!.id)?.status).toBe('accepted');
    expect(now.get(second!.id)).toMatchObject({ status: 'rejected', decision_reason: 'known, and wanted' });
    // and is what a restart finds
    const kept = (await store.all<{ opportunities: Opp[] }>('analysis_cache')).flatMap((c) => c.opportunities);
    expect(kept.find((o) => o.id === first!.id)?.status).toBe('accepted');
  });
});
