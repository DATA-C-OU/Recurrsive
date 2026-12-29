/**
 * A project is analyzed again by naming it, as every route names a project:
 * `?project=<id or slug>`, or nothing at all on a server that has one. On the
 * real server and engine; nothing is replaced.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let root = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'analyze-admin')).token}` };

/** Ask for an analysis and, when it was taken, wait until the project's is done. */
async function ask(url: string, payload?: Record<string, unknown>) {
  const res = await app.inject({ method: 'POST', url, headers: auth, ...(payload ? { payload } : {}) });
  const body = res.json() as { message: string; code?: string; project?: { id: string; slug: string; name: string } };
  if (res.statusCode === 202) {
    await eventually(async () => {
      const s = (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${body.project!.id}`, headers: auth })).json().data;
      if (s.phase === 'complete' && !s.running) return true;
      if (s.phase === 'error') throw new Error(s.error);
    }, 'the analysis to finish');
  }
  return { ...body, status: res.statusCode };
}
const runsOf = async (project: string): Promise<number> =>
  ((await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${project}`, headers: auth })).json().data as unknown[]).length;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'named-'));
  for (const name of ['first', 'second']) await cp(FIXTURE, join(root, name), { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

describe('analyzing a project by naming it', () => {
  it('a server with no project says the three ways to say what to analyze', async () => {
    const none = await ask('/api/v1/analyze');
    expect(none.status).toBe(400);
    expect(none.message).toBe('Say what to analyze: "gitUrl" (a git repository URL), "path" (an allowed local directory), or ?project=<id or slug> for a project this server has.');
  });

  it('a server with one project analyzes it again with nothing said, as every route reads it', async () => {
    const first = await ask('/api/v1/analyze', { path: join(root, 'first') });
    expect(first.status).toBe(202);
    const again = await ask('/api/v1/analyze');
    expect(again).toMatchObject({ status: 202, project: { id: first.project!.id } });
    expect(await runsOf(first.project!.id)).toBe(2);
  });

  it('a server with several takes the name, by slug or id, and analyzes the project at the address it has', async () => {
    const second = await ask('/api/v1/analyze', { path: join(root, 'second') });
    expect(second.status).toBe(202);
    const projects = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data as Array<{ id: string; slug: string; repository: string }>;
    const first = projects.find((p) => p.repository === join(root, 'first'))!;

    // Nothing said: which one is not a guess the server makes
    const unnamed = await ask('/api/v1/analyze');
    expect(unnamed).toMatchObject({ status: 400, code: 'PROJECT_REQUIRED' });
    expect(unnamed.message).toMatch(/^This server has 2 projects \(.+\): name the one to analyze with \?project=<slug>\.$/);

    for (const name of [first.slug, first.id]) expect(await ask(`/api/v1/analyze?project=${name}`)).toMatchObject({ status: 202, project: { id: first.id } });
    expect(await runsOf(first.id)).toBe(4);
    expect(await runsOf(second.project!.id)).toBe(1);

    // What goes with an analysis still goes with a named one
    expect(await ask(`/api/v1/analyze?project=${first.slug}`, { include_reasoning: false, analyzers: ['security'] })).toMatchObject({ status: 202, project: { id: first.id } });
    expect(await ask('/api/v1/analyze?project=no-such-project')).toMatchObject({ status: 404, code: 'UNKNOWN_PROJECT' });
  });

  it('a name beside an address is taken when they are one project, and refused when they are two', async () => {
    const projects = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data as Array<{ id: string; slug: string; name: string; repository: string }>;
    const first = projects.find((p) => p.repository === join(root, 'first'))!;
    // What the dashboard sent before it named the project alone: the project's own address, on its page
    expect(await ask(`/api/v1/analyze?project=${first.slug}`, { path: join(root, 'first') })).toMatchObject({ status: 202, project: { id: first.id } });
    const two = await ask(`/api/v1/analyze?project=${first.slug}`, { path: join(root, 'second') });
    expect(two).toMatchObject({ status: 400, code: 'PROJECT_MISMATCH' });
    expect(two.message).toBe(`?project=${first.slug} is the project "${first.name}", and the address given is not its repository: say what to analyze one way.`);
    // A branch is part of a git address: beside a name, or a path, it would be ignored, so it is refused
    for (const url of [`/api/v1/analyze?project=${first.slug}`, '/api/v1/analyze']) {
      const branched = await ask(url, { branch: 'develop', ...(url.includes('?') ? {} : { path: join(root, 'first') }) });
      expect(branched.status).toBe(400);
      expect(branched.message).toBe('"branch" goes with "gitUrl": a project is analyzed on the branch it has, and a path as it is.');
    }
  });
});
