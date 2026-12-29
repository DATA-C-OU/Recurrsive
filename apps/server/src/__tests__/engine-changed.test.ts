/**
 * A project says whether another version of the engine made its latest analysis:
 * each analysis records the code that made its findings, and the server
 * compares it with the code it runs. Real server, real analyses.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { engineVersion } from '#engine';
import { createServer } from '../index.js';
import { store } from '../store.js';
import { newProjectRecord, type ProjectRecord } from '../project-records.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
let app: FastifyInstance;
let base = '';
let dir = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'engine-changed-admin')).token}` };

async function analyze(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  const id = res.json().project.id as string;
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${id}`, headers: admin })).json().data;
    if (s.phase === 'error') throw new Error(s.error);
    return s.phase === 'complete' && !s.running ? true : undefined;
  }, 'the analysis to finish');
  return id;
}
const listed = async (id: string) => ((await app.inject({ method: 'GET', url: '/api/v1/projects', headers: admin })).json().data as Array<ProjectRecord & { engineChanged: boolean }>).find((p) => p.id === id)!;
const one = async (id: string) => (await app.inject({ method: 'GET', url: `/api/v1/projects/${id}`, headers: admin })).json().data as ProjectRecord & { engineChanged: boolean };

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'server-rules-'));
  dir = join(base, 'app');
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(base, { recursive: true, force: true });
});

describe('whether another version of the engine analyzed a project', () => {
  it('is no for an analysis the running rules made, and it records which made it', async () => {
    const id = await analyze();
    expect(await listed(id)).toMatchObject({ engineChanged: false, engineVersion: engineVersion() });
    expect(await one(id)).toMatchObject({ engineChanged: false });
    const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${id}`, headers: admin })).json().data;
    expect(history[0]).toMatchObject({ status: 'success', engineVersion: engineVersion() });
  });

  it('is yes for one other rules made, or made before runs recorded it, until it is analyzed again', async () => {
    const id = await analyze();
    const record = (await store.get<ProjectRecord>('projects', id))!;
    await store.set('projects', id, { ...record, engineVersion: 'made-by-earlier-rules' });
    expect(await listed(id)).toMatchObject({ engineChanged: true });
    expect(await one(id)).toMatchObject({ engineChanged: true });
    const { engineVersion: _dropped, ...before } = record;
    await store.set('projects', id, before);
    expect(await listed(id)).toMatchObject({ engineChanged: true });
    await analyze();
    expect(await listed(id)).toMatchObject({ engineChanged: false, engineVersion: engineVersion() });
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBeLessThan(300);
  });

  it('is no for a project never analyzed: there is nothing an earlier rule found', async () => {
    const fresh = newProjectRecord({ name: 'never-analyzed-rules', repository: '/srv/never-analyzed-rules' });
    await store.set('projects', fresh.id, fresh);
    expect(await listed(fresh.id)).toMatchObject({ engineChanged: false });
    await store.delete('projects', fresh.id);
  });
});
