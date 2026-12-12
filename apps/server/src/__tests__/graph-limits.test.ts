/**
 * The knowledge graph's heavy requests on the real server and a real SQLite
 * graph: a neighbourhood visits each entity once, spans at most 3 hops and
 * returns at most 500 entities (saying so when there were more); a snapshot
 * import holds at most 200,000 entities and relationships and is written in
 * one transaction, whole or not at all; the entities and the relationships
 * are listed a page at a time with how many there are in all; a search finds
 * a term anywhere inside a name, in every entity of the graph.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { MAX_NEIGHBORS } from '../routes/graph.js';
import { MAX_SNAPSHOT_RECORDS } from '@recurrsive/graph';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const admin = { authorization: `Bearer ${(await signIn('admin', 'graph-admin')).token}` };
const NOW = '2026-12-08T00:00:00.000Z';

let app: FastifyInstance;
let dir = '';
let project = '';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entity = (n: number) => ({ id: id(n), type: 'function', name: `f${n}`, qualified_name: `src/f.ts:f${n}`, source: 'test', properties: {}, tags: [], created_at: NOW, updated_at: NOW, last_seen_at: NOW });
const rel = (n: number, from: number, to: number) => ({ id: id(5_000_000 + n), type: 'calls', source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'test', created_at: NOW, updated_at: NOW });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-graph-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env['RECURRSIVE_ALLOWED_PATHS'] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir } });
  expect(started.statusCode, started.body).toBe(202);
  project = started.json().project.id as string;
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');

  // A dense neighbourhood: a clique of 40 (every pair related both ways), one of them also the center of a star of 600
  const entities = [...Array.from({ length: 40 }, (_, i) => entity(1 + i)), ...Array.from({ length: 600 }, (_, i) => entity(1000 + i))];
  const relationships = [];
  let n = 0;
  for (let a = 1; a <= 40; a++) for (let b = 1; b <= 40; b++) if (a !== b) relationships.push(rel(n++, a, b));
  for (let i = 0; i < 600; i++) relationships.push(rel(n++, 40, 1000 + i));
  const imported = await app.inject({ method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin, payload: { entities, relationships } });
  expect(imported.statusCode, imported.body).toBe(200);
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('a neighbourhood', () => {
  it('returns each entity once, with its distance, the nearest first', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${id(1)}/neighbors?depth=1&project=${project}`, headers: admin });
    expect(res.statusCode, res.body).toBe(200);
    const data = res.json().data as { entities: Array<{ id: string }>; hops: Record<string, number>; truncated: boolean; entity_count: number; relationship_count: number };
    const ids = data.entities.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(Array.from({ length: 40 }, (_, i) => id(1 + i))));
    expect(data.hops[id(1)]).toBe(0);
    expect(data.hops[id(2)]).toBe(1);
    expect(data).toMatchObject({ truncated: false, entity_count: 40, relationship_count: 40 * 39 });
  });

  it('beyond 500 entities, returns the nearest 500 and says the neighbourhood is larger', async () => {
    const started = Date.now();
    const res = await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${id(1)}/neighbors?depth=3&project=${project}`, headers: admin });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(res.statusCode, res.body).toBe(200);
    const data = res.json().data as { entities: Array<{ id: string }>; hops: Record<string, number>; truncated: boolean; limit: number; note?: string };
    expect(data.entities).toHaveLength(MAX_NEIGHBORS);
    expect(data).toMatchObject({ truncated: true, limit: MAX_NEIGHBORS });
    expect(data.note).toMatch(/^The neighbourhood is larger than shown: the 500 nearest entities/);
    // the clique (distance 0 and 1) comes first, then star leaves at distance 2
    expect(data.entities.slice(0, 40).every((e) => data.hops[e.id]! <= 1)).toBe(true);
    expect(data.entities.slice(40).every((e) => data.hops[e.id] === 2)).toBe(true);
  });

  it('spans at most 3 hops', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${id(1)}/neighbors?depth=4&project=${project}`, headers: admin });
    expect(res.statusCode).toBe(400);
  });
});

describe('a snapshot import', () => {
  it('waits for an analysis of the project, whose worker writes the graph: one writer at a time', async () => {
    const again = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir } });
    expect(again.statusCode, again.body).toBe(202);
    // The worker's start alone takes longer than this request: the analysis is running when it is asked
    const refused = await app.inject({ method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin, payload: { entities: [entity(1)], relationships: [] } });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'ANALYSIS_RUNNING' });
    await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
    // What was imported before the analysis is still there: the analysis wrote its own source's entities, not another's
    const still = await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${id(1)}?project=${project}`, headers: admin });
    expect(still.statusCode, still.body).toBe(200);
  });

  it('holds at most 200,000 entities and 200,000 relationships', async () => {
    const tooMany = Array.from({ length: MAX_SNAPSHOT_RECORDS + 1 }, () => ({}));
    const res = await app.inject({ method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin, payload: { entities: [], relationships: tooMany } });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'SNAPSHOT_TOO_LARGE' });
    expect(res.json().message).toContain('at most 200,000 entities and 200,000 relationships');
  });

  it('is written whole or not at all', async () => {
    const stats = async () => (await app.inject({ method: 'GET', url: `/api/v1/graph/stats?project=${project}`, headers: admin })).json().data as { total_entities: number; total_relationships: number };
    const before = await stats();
    // the second relationship points at an entity that does not exist: nothing of the import is kept
    const res = await app.inject({
      method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin,
      payload: { entities: [entity(9001), entity(9002)], relationships: [rel(9001, 9001, 9002), rel(9002, 9001, 9999)] },
    });
    expect(res.statusCode).toBe(500);
    expect(await stats()).toEqual(before);
    // what failed and which request to quote, never the database's own words
    const body = res.json() as { error: string; message: string; requestId: string };
    expect(body.error).toBe('Internal Server Error');
    expect(body.message).toBe(`Failed to import snapshot. The details are in the server log under request ${body.requestId}.`);
    expect(res.body).not.toMatch(/FOREIGN|constraint|upsert/i);
  });
});

describe('the lists of entities and relationships', () => {
  type Listed = { data: Array<{ id: string; type: string }>; total: number; limit: number; offset: number };
  const stats = async () => (await app.inject({ method: 'GET', url: `/api/v1/graph/stats?project=${project}`, headers: admin })).json().data as {
    total_entities: number; total_relationships: number; entities_by_type: Record<string, number>; relationships_by_type: Record<string, number>;
  };
  const list = async (what: 'entities' | 'relationships', query = ''): Promise<Listed> => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/graph/${what}?project=${project}${query}`, headers: admin });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as Listed;
  };

  it('give a page and how many there are in all, each record once across the pages', async () => {
    const s = await stats();
    for (const [what, total] of [['entities', s.total_entities], ['relationships', s.total_relationships]] as const) {
      const first = await list(what);
      expect(first, what).toMatchObject({ total, limit: 50, offset: 0 });
      expect(first.data, what).toHaveLength(50);
      // Every page, 500 at a time: all of them, none twice
      const ids = new Set<string>();
      for (let offset = 0; offset < total; offset += 500) {
        const page = await list(what, `&limit=500&offset=${offset}`);
        expect(page.total).toBe(total);
        for (const r of page.data) ids.add(r.id);
      }
      expect(ids.size, what).toBe(total);
      expect((await list(what, `&limit=500&offset=${total}`)).data).toEqual([]);
      // More than a page holds is refused, naming the bound: never answered with fewer as if that were all that was asked
      const tooMany = await app.inject({ method: 'GET', url: `/api/v1/graph/${what}?project=${project}&limit=9999`, headers: admin });
      expect(tooMany.statusCode).toBe(400);
      expect(tooMany.json().message).toBe('Query parameter "limit" must be <= 500.');
    }
  });

  it('give those of one type, counted as the statistics count them', async () => {
    const s = await stats();
    const functions = await list('entities', '&type=function&limit=5');
    expect(functions.total).toBe(s.entities_by_type['function']);
    expect(functions.data.map((e) => e.type)).toEqual(Array.from({ length: 5 }, () => 'function'));
    const calls = await list('relationships', '&type=calls&limit=5');
    expect(calls.total).toBe(s.relationships_by_type['calls']);
    expect(calls.data.every((r) => r.type === 'calls')).toBe(true);
    // A type the graph does not have is refused with the types it has: never "none found"
    const unknown = await app.inject({ method: 'GET', url: `/api/v1/graph/relationships?project=${project}&type=no-such-type`, headers: admin });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().message).toMatch(/^Query parameter "type" must be one of: contains, imports, /);
  });
});

describe('a search', () => {
  type Found = { data: Array<{ id: string; name: string; type: string; score?: number }>; total: number };
  const get = async (url: string): Promise<Found> => {
    const res = await app.inject({ method: 'GET', url: `${url}&project=${project}`, headers: admin });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as Found;
  };

  it('finds a term inside a name, whatever its case, the closest name first', async () => {
    // The fixture's functions `fetchRates` and `loadTemplate` (src/server.ts)
    const rates = await get('/api/v1/graph/search?q=rates');
    expect(rates.data.map((e) => e.name)).toContain('fetchRates');
    expect((await get('/api/v1/graph/search?q=TEMPLATE')).data[0]).toMatchObject({ name: 'loadTemplate', type: 'function' });
    // A name that is the query comes before the names that contain it
    const f10 = await get('/api/v1/graph/search?q=f10&limit=5');
    expect(f10.data[0]!.name).toBe('f10');
    expect(f10.data).toHaveLength(5);
  });

  it('is the same search for the whole analysis: every entity is looked at, not the first of each type', async () => {
    // f1599 is the last of 640 imported functions
    const all = await get('/api/v1/search?q=f1599');
    expect(all.data).toContainEqual({ type: 'entity', id: id(1599), name: 'f1599', match: 'f1599', score: 0.9 });
    const entities = await get('/api/v1/search?q=Rates&scope=entities');
    expect(entities.data.map((e) => e.name)).toContain('fetchRates');
    expect(entities.data.every((e) => e.type === 'entity')).toBe(true);
    // Findings and opportunities are found by the same rule: a term anywhere in the title or the text
    const findings = await get('/api/v1/search?q=TIMEOUT&scope=findings');
    expect(findings.data.length).toBeGreaterThan(0);
    expect(findings.data.every((r) => r.type === 'finding')).toBe(true);
    expect((await get('/api/v1/search?q=zzzz-nothing-has-this')).data).toEqual([]);
  });
});
