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
import { projects } from '../project-states.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const RULE = 'security.insecure-random-token';
let app: FastifyInstance;
let git: GitServer;
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'decide-admin')).token}` };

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

    // the project's own page reads the copy kept under its ID: it sees the decision too
    const page = (await app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/opportunities`, headers: admin })).json().data as Opp[];
    expect(page.find((x) => x.id === o.id)).toMatchObject({ status: 'rejected', false_positive: true });
  });

  it('a false-positive rejection lowers the rule\'s confidence at the next analysis', async () => {
    const before = await target();
    await analyze();
    const after = await target();
    expect(after).toMatchObject({ id: before.id, status: 'rejected', false_positive: true });
    expect(after.confidence).toBeLessThan(before.confidence);
  });
});
