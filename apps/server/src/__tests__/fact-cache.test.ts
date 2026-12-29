/**
 * The server keeps each project's files' facts beside its knowledge graph,
 * reuses them at the next analysis, and deletes them with the project. Real
 * server, real analyses, graphs on disk.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { projectFactCachePath } from '../state.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
let app: FastifyInstance;
let base = '';
let dir = '';
let graphPath: string | undefined;
const admin = { authorization: `Bearer ${(await signIn('admin', 'fact-cache-admin')).token}` };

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

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'server-facts-'));
  dir = join(base, 'app');
  await cp(FIXTURE, dir, { recursive: true });
  graphPath = process.env['GRAPH_DB_PATH'];
  process.env['GRAPH_DB_PATH'] = join(base, 'data', 'graph.db');
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  if (graphPath === undefined) delete process.env['GRAPH_DB_PATH'];
  else process.env['GRAPH_DB_PATH'] = graphPath;
  await rm(base, { recursive: true, force: true });
});

describe('the facts of a project\'s files on a server', () => {
  it('are kept beside its graph, reused at the next analysis, and deleted with it', async () => {
    const id = await analyze();
    const file = projectFactCachePath(dir)!;
    expect(file.startsWith(join(base, 'data', 'facts'))).toBe(true);
    expect((await stat(file)).size).toBeGreaterThan(0);
    // A second analysis of the same files gives the same findings (that it read them from the cache is the engine's tests')
    const findings = (await app.inject({ method: 'GET', url: `/api/v1/findings?project=${id}&limit=200`, headers: admin })).json().data.length;
    await analyze();
    expect((await app.inject({ method: 'GET', url: `/api/v1/findings?project=${id}&limit=200`, headers: admin })).json().data.length).toBe(findings);
    const deleted = await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin });
    expect(deleted.statusCode, deleted.body).toBeLessThan(300);
    await expect(stat(file)).rejects.toThrow();
  });
});
