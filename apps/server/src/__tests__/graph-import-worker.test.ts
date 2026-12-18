/**
 * A snapshot import into a knowledge graph kept in a file (as production
 * keeps them), on the real server: it is written by a worker thread, so the
 * server keeps answering while up to 200,000 records are written; it is
 * checked and refused as before, written whole or not at all, and has the
 * analyses' turn: none starts writing the graph meanwhile.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const NOW = '2026-12-18T00:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entity = (n: number) => ({ id: id(n), type: 'function', name: `f${n}`, qualified_name: `src/f.ts:f${n}`, source: 'import-test', properties: {}, tags: [], created_at: NOW, updated_at: NOW, last_seen_at: NOW });
const rel = (n: number, from: number, to: number) => ({ id: id(5_000_000 + n), type: 'calls', source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'import-test', created_at: NOW, updated_at: NOW });

let app: FastifyInstance;
let base = '';
let graphPath: string | undefined;
let project = '';
let admin: { authorization: string };

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'recurrsive-graph-import-'));
  const dir = join(base, 'app');
  await cp(FIXTURE, dir, { recursive: true });
  graphPath = process.env['GRAPH_DB_PATH'];
  process.env['GRAPH_DB_PATH'] = join(base, 'data', 'graph.db');
  process.env['RECURRSIVE_ALLOWED_PATHS'] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  admin = { authorization: `Bearer ${(await signIn('admin', 'graph-import-admin')).token}` };
  const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir } });
  expect(started.statusCode, started.body).toBe(202);
  project = started.json().project.id as string;
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
});

afterAll(async () => {
  await app.close();
  if (graphPath === undefined) delete process.env['GRAPH_DB_PATH'];
  else process.env['GRAPH_DB_PATH'] = graphPath;
  await rm(base, { recursive: true, force: true });
});

const importing = (payload: unknown) => app.inject({ method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin, payload });

describe('a snapshot import into a graph kept in a file', () => {
  it('is written by a worker: the server keeps answering while a large one is written', async () => {
    const N = 60_000;
    const entities = Array.from({ length: N }, (_, i) => entity(1 + i));
    const relationships = Array.from({ length: N - 1 }, (_, i) => rel(i, 1 + i, 2 + i));
    // The longest the thread that answers requests went without running anything else: the gaps between a 10 ms ticker's ticks
    let last = Date.now();
    let longest = 0;
    const ticker = setInterval(() => {
      const now = Date.now();
      longest = Math.max(longest, now - last);
      last = now;
    }, 10);
    const started = Date.now();
    const res = await importing({ entities, relationships });
    const took = Date.now() - started;
    clearInterval(ticker);
    longest = Math.max(longest, Date.now() - last);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data).toMatchObject({ entities_imported: N, relationships_imported: N - 1 });
    expect(longest, `held ${longest} ms of ${took} ms`).toBeLessThan(took / 2);
    // What the worker wrote, this thread's own connection reads
    const read = await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${id(N)}?project=${project}`, headers: admin });
    expect(read.statusCode, read.body).toBe(200);
  }, 120_000);

  it('is refused and written as before: too large, or not whole', async () => {
    const tooMany = await importing({ entities: [], relationships: Array.from({ length: 200_001 }, () => ({})) });
    expect(tooMany.statusCode).toBe(413);
    expect(tooMany.json()).toMatchObject({ code: 'SNAPSHOT_TOO_LARGE' });
    const stats = async () => (await app.inject({ method: 'GET', url: `/api/v1/graph/stats?project=${project}`, headers: admin })).json().data as { total_entities: number };
    const before = await stats();
    // a relationship to an entity that does not exist: nothing of the import is kept, and the answer quotes no database words
    const broken = await importing({ entities: [entity(900_001)], relationships: [rel(900_001, 900_001, 999_999)] });
    expect(broken.statusCode).toBe(500);
    expect(broken.body).not.toMatch(/FOREIGN|constraint|upsert/i);
    expect(await stats()).toEqual(before);
  });

  it("has the analyses' turn: refused while an analysis runs, as a person's analysis is", async () => {
    const again = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: join(base, 'app') } });
    expect(again.statusCode, again.body).toBe(202);
    const refused = await importing({ entities: [entity(1)], relationships: [] });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'ANALYSIS_RUNNING' });
    await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
  });
});
