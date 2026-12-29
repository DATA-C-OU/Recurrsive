/**
 * The knowledge graph's heavy requests on the real server and a real SQLite
 * graph: a neighbourhood visits each entity once, spans at most 3 hops and
 * returns at most 500 entities (saying so when there were more); an entity
 * comes with its own connections, a kind and a page at a time; the
 * entities are listed a page at a time with how many there are in all; a
 * search finds a term anywhere inside a name, in every entity of the graph;
 * the whole graph is given as one file, in each of its formats; and its map
 * says the project's parts, with what is open in each.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { MAX_NEIGHBORS } from '../routes/graph.js';
import type { Entity, Relationship } from '#core';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const admin = { authorization: `Bearer ${(await signIn('admin', 'graph-admin')).token}` };
const NOW = '2026-12-08T00:00:00.000Z';

let app: FastifyInstance;
let dir = '';
let project = '';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entity = (n: number): Entity => ({ id: id(n), type: 'function', name: `f${n}`, qualified_name: `src/f.ts:f${n}`, source: 'test', properties: {}, tags: [], created_at: NOW, updated_at: NOW });
const rel = (n: number, from: number, to: number): Relationship => ({ id: id(5_000_000 + n), type: 'calls', source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'test', created_at: NOW, updated_at: NOW });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'graph-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir } });
  expect(started.statusCode, started.body).toBe(202);
  project = started.json().project.id as string;
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');

  // A dense neighbourhood: a clique of 40 (every pair related both ways), one of them also the center of a star of 600
  const entities = [...Array.from({ length: 40 }, (_, i) => entity(1 + i)), ...Array.from({ length: 600 }, (_, i) => entity(1000 + i))];
  const relationships: Relationship[] = [];
  let n = 0;
  for (let a = 1; a <= 40; a++) for (let b = 1; b <= 40; b++) if (a !== b) relationships.push(rel(n++, a, b));
  for (let i = 0; i < 600; i++) relationships.push(rel(n++, 40, 1000 + i));
  // Written beside what the analysis found, by the graph's own client: no route writes a graph
  await (await projects.resolve(project)).getGraph().upsertMany(entities, relationships);
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('an entity and its connections', () => {
  interface Kind { direction: string; type: string; label: string; total: number; connections: Array<{ relationship: Relationship; entity: Entity }> }
  const get = (path: string) => app.inject({ method: 'GET', url: `/api/v1/graph/entities/${path}${path.includes('?') ? '&' : '?'}project=${project}`, headers: admin });

  it('gives the first of each kind and how many there are, in words, whatever their number', async () => {
    // The one entity that is in the clique of 40 and the center of the star of 600
    const res = await get(id(40));
    expect(res.statusCode, res.body).toBe(200);
    const data = res.json().data as { entity: Entity; connections: Kind[] };
    expect(Object.keys(data)).toEqual(['entity', 'connections']);
    expect(data.entity.id).toBe(id(40));
    expect(data.connections.map((k) => [k.label, k.direction, k.type, k.total, k.connections.length])).toEqual([
      ['Calls', 'out', 'calls', 639, 20], ['Called by', 'in', 'calls', 39, 20],
    ]);
    // Its own: every one has it at one end, and the entity given with it at the other
    for (const kind of data.connections) {
      for (const { relationship: r, entity: other } of kind.connections) expect([r.source_id, r.target_id]).toEqual(kind.direction === 'out' ? [id(40), other.id] : [other.id, id(40)]);
    }
  });

  it('gives the rest a page at a time, by name', async () => {
    const seen: string[] = [];
    for (let offset = 0; offset < 800; offset += 200) {
      const res = await get(`${id(40)}/connections?direction=out&type=calls&limit=200&offset=${offset}`);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ limit: 200, offset });
      const kinds = res.json().data as Kind[];
      expect(kinds.map((k) => [k.label, k.total])).toEqual([['Calls', 639]]);
      seen.push(...kinds[0]!.connections.map((c) => c.entity.qualified_name));
    }
    expect(seen).toHaveLength(639);
    expect(seen).toEqual([...new Set(seen)].sort());
  });

  it('refuses what it does not take, and says when there is no such entity', async () => {
    expect((await get(`${id(40)}/connections?limit=201`)).statusCode).toBe(400);
    expect((await get(`${id(40)}/connections?type=no-such-kind`)).json().message).toMatch(/^Query parameter "type" must be one of: contains, imports/);
    expect((await get(`${id(40)}/connections?direction=both`)).statusCode).toBe(400);
    for (const path of [id(9_999_999), `${id(9_999_999)}/connections`]) expect((await get(path)).statusCode).toBe(404);
  });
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

describe('the list of entities', () => {
  type Listed = { data: Array<{ id: string; type: string }>; total: number; limit: number; offset: number };
  const stats = async () => (await app.inject({ method: 'GET', url: `/api/v1/graph/stats?project=${project}`, headers: admin })).json().data as {
    total_entities: number; total_relationships: number; entities_by_type: Record<string, number>; relationships_by_type: Record<string, number>;
  };
  const list = async (query = ''): Promise<Listed> => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/graph/entities?project=${project}${query}`, headers: admin });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as Listed;
  };

  it('begins with what the most depends on, each entity with how many depend on it, as its own page counts them', async () => {
    const total = (await stats()).total_entities;
    const all = (await list(`&limit=500`)).data as Array<{ id: string; type: string; qualified_name: string; dependents: number }>;
    expect(all.length).toBe(Math.min(500, total));
    // never one that fewer depend on before one that more do
    expect(all.map((e) => e.dependents)).toEqual([...all.map((e) => e.dependents)].sort((a, b) => b - a));
    expect(all[0]!.dependents).toBeGreaterThan(0);
    // the first's count is what its own page says of it: the relationships of dependence that come to it
    const own = (await app.inject({ method: 'GET', url: `/api/v1/graph/entities/${all[0]!.id}?project=${project}`, headers: admin })).json().data as {
      connections: Array<{ direction: string; type: string; total: number }>;
    };
    expect(own.connections.filter((k) => k.direction === 'in' && ['depends_on', 'imports', 'uses_model'].includes(k.type)).reduce((n, k) => n + k.total, 0)).toBe(all[0]!.dependents);
    // of one type, the most depended on of that type first
    const files = (await list('&type=file&limit=5')).data as Array<{ type: string; dependents: number }>;
    expect(files.every((e) => e.type === 'file')).toBe(true);
    expect(files.map((e) => e.dependents)).toEqual([...files.map((e) => e.dependents)].sort((a, b) => b - a));
  });

  it('gives a page and how many there are in all, each record once across the pages', async () => {
    const total = (await stats()).total_entities;
    const first = await list();
    expect(first).toMatchObject({ total, limit: 50, offset: 0 });
    expect(first.data).toHaveLength(50);
    // Every page, 500 at a time: all of them, none twice
    const ids = new Set<string>();
    for (let offset = 0; offset < total; offset += 500) {
      const page = await list(`&limit=500&offset=${offset}`);
      expect(page.total).toBe(total);
      for (const r of page.data) ids.add(r.id);
    }
    expect(ids.size).toBe(total);
    expect((await list(`&limit=500&offset=${total}`)).data).toEqual([]);
    // More than a page holds is refused, naming the bound: never answered with fewer as if that were all that was asked
    const tooMany = await app.inject({ method: 'GET', url: `/api/v1/graph/entities?project=${project}&limit=9999`, headers: admin });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json().message).toBe('Query parameter "limit" must be <= 500.');
  });

  it('gives those of one type, counted as the statistics count them', async () => {
    const s = await stats();
    const functions = await list('&type=function&limit=5');
    expect(functions.total).toBe(s.entities_by_type['function']);
    expect(functions.data.map((e) => e.type)).toEqual(Array.from({ length: 5 }, () => 'function'));
    // A type the graph does not have is refused with the types it has: never "none found"
    const unknown = await app.inject({ method: 'GET', url: `/api/v1/graph/entities?project=${project}&type=no-such-type`, headers: admin });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().message).toMatch(/^Query parameter "type" must be one of: /);
  });
});

describe('the graph as a file', () => {
  const file = (format: string) => app.inject({ method: 'GET', url: `/api/v1/graph/export/${format}?project=${project}`, headers: admin });
  const stats = async () => (await app.inject({ method: 'GET', url: `/api/v1/graph/stats?project=${project}`, headers: admin })).json().data as { total_entities: number; total_relationships: number };

  it('is the whole graph as JSON: every entity and relationship, with counts of what it holds', async () => {
    const res = await file('json');
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['content-disposition']).toMatch(new RegExp(`^attachment; filename="${PRODUCT.id}-graph-.+\\.json"$`));
    const graph = JSON.parse(res.body) as { project: string; entities: Array<{ id: string }>; relationships: Array<{ source_id: string; target_id: string }>; stats: { entity_count: number; relationship_count: number } };
    const s = await stats();
    expect(graph.stats).toMatchObject({ entity_count: s.total_entities, relationship_count: s.total_relationships });
    expect(graph.entities).toHaveLength(s.total_entities);
    expect(graph.relationships).toHaveLength(s.total_relationships);
    // Named as the project is named, never by where the server keeps its checkout
    expect(graph.project).not.toContain(dir);
    // Every relationship joins two entities the file holds
    const ids = new Set(graph.entities.map((e) => e.id));
    expect(graph.relationships.every((r) => ids.has(r.source_id) && ids.has(r.target_id))).toBe(true);
  });

  it('is the same graph as GraphML: a node for each entity, an edge for each relationship', async () => {
    const res = await file('graphml');
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    expect(res.headers['content-type']).toContain('application/xml');
    expect(res.headers['content-disposition']).toMatch(new RegExp(`filename="${PRODUCT.id}-graph-.+\\.graphml"$`));
    const s = await stats();
    expect(res.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<graphml xmlns="http://graphml.graphdrawing.org/xmlns">')).toBe(true);
    expect(res.body.trimEnd().endsWith('</graphml>')).toBe(true);
    expect(res.body.match(/<node id="/g)).toHaveLength(s.total_entities);
    expect(res.body.match(/<edge id="/g)).toHaveLength(s.total_relationships);
    expect(res.body).toContain(`<node id="${id(1)}">`);
    expect(res.body).toContain('<data key="name">f1</data>');
  });

  it('refuses a format that is not one of them, naming them, and a project that was never analyzed', async () => {
    const csv = await file('csv');
    expect(csv.statusCode).toBe(400);
    expect(csv.json()).toMatchObject({ supported_formats: ['json', 'graphml'] });
    const empty = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'never analyzed', repository: join(tmpdir(), 'graph-never-analyzed') } });
    expect(empty.statusCode, empty.body).toBe(201);
    const none = await app.inject({ method: 'GET', url: `/api/v1/graph/export/json?project=${empty.json().data.id}`, headers: admin });
    expect(none.statusCode).toBe(404);
    expect(none.json().code).toBe('NO_ANALYSIS');
  });

  it('is the one way the graph leaves the server: the routes it replaces are gone, and none writes a graph', async () => {
    for (const url of ['/api/v1/snapshots/export', '/api/v1/export/graph/json', '/api/v1/graph/relationships']) {
      expect((await app.inject({ method: 'GET', url: `${url}?project=${project}`, headers: admin })).statusCode, url).toBe(404);
    }
    const written = await app.inject({ method: 'POST', url: `/api/v1/snapshots/import?project=${project}`, headers: admin, payload: { entities: [], relationships: [] } });
    expect(written.statusCode).toBe(404);
  });
});

describe('a search', () => {
  type Found = { data: Array<{ id: string; name: string; type: string; match?: string; place?: string | null; severity?: string; status?: string }>; total: number };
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
    expect(all.data).toContainEqual(expect.objectContaining({ type: 'entity', id: id(1599), name: 'f1599', match: 'f1599', entity_type: 'function' }));
    const entities = await get('/api/v1/search?q=Rates&scope=entities');
    expect(entities.data.map((e) => e.name)).toContain('fetchRates');
    expect(entities.data.every((e) => e.type === 'entity')).toBe(true);
    // Findings and opportunities are found by the same rule: a term anywhere in the title or the text
    const findings = await get('/api/v1/search?q=TIMEOUT&scope=findings');
    expect(findings.data.length).toBeGreaterThan(0);
    expect(findings.data.every((r) => r.type === 'finding')).toBe(true);
    expect((await get('/api/v1/search?q=zzzz-nothing-has-this')).data).toEqual([]);
  });

  it('says where each is and how it stands, gives so many of each kind, and finds one by its file or by its id', async () => {
    const [opportunity] = (await get('/api/v1/opportunities?limit=1')).data;
    const { data } = await get('/api/v1/search?q=src/server.ts&limit=2');
    for (const type of ['opportunity', 'finding', 'entity']) {
      const some = data.filter((r) => r.type === type);
      expect(some.length, type).toBeGreaterThan(0);
      expect(some.length, type).toBeLessThanOrEqual(2);
      expect(some.every((r) => r.place), type).toBe(true);
    }
    // The file itself is what was asked for: before what only mentions it
    expect(data[0]).toMatchObject({ type: 'entity', place: expect.stringContaining('src/server.ts') });
    // What the CLI prints, or the first part of it
    for (const part of [opportunity!.id, opportunity!.id.slice(0, 8)]) {
      expect((await get(`/api/v1/search?q=${part}`)).data[0]).toMatchObject({ type: 'opportunity', id: opportunity!.id, status: 'proposed', severity: expect.any(String) });
    }
    // Closed, it is still found, after the open ones that match as well
    const all = (await get('/api/v1/search?q=e&scope=opportunities')).data;
    const first = all[0]!;
    const decide = (status: string) => app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${first.id}?project=${project}`, headers: admin, payload: { status } });
    expect((await decide('rejected')).statusCode).toBe(200);
    const after = (await get('/api/v1/search?q=e&scope=opportunities')).data;
    expect(after).toHaveLength(all.length);
    expect(after.findIndex((r) => r.id === first.id)).toBeGreaterThan(0);
    expect((await decide('proposed')).statusCode).toBe(200);
  });
});

describe('GET /api/v1/graph/map', () => {
  const map = async (within?: string) => (await app.inject({ method: 'GET', url: `/api/v1/graph/map?project=${project}${within === undefined ? '' : `&within=${encodeURIComponent(within)}`}`, headers: admin })).json().data as {
    within: string | null; parts: Array<{ path: string; files: number; open: number }>; uses: Array<{ from: string; to: string }>;
  };

  it('says the parts of the project and how many open opportunities have a place in each', async () => {
    const { parts, within } = await map();
    expect(within).toBeNull();
    expect(parts.map((p) => p.path).sort()).toEqual(['*', 'src']);
    const open = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?project=${project}&status=open&limit=500`, headers: admin })).json().data as Array<{ locations: Array<{ file: string }> }>;
    // One with several places in a part is one there; the root's own files are a part as well
    const inSrc = open.filter((o) => o.locations.some((l) => l.file.startsWith('src/'))).length;
    expect(inSrc).toBeGreaterThan(0);
    expect(parts.find((p) => p.path === 'src')!.open).toBe(inSrc);
    expect(parts.find((p) => p.path === '*')!.open).toBe(open.filter((o) => o.locations.some((l) => !l.file.startsWith('src/'))).length);
  });

  it('is of a folder too, however its path is written, and of one with no source it has no parts', async () => {
    expect(await map('/src/')).toMatchObject({ within: 'src', parts: [{ path: 'src' }] });
    expect((await map('no/such')).parts).toEqual([]);
  });
});
