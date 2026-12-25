/**
 * What an entity is connected to and what is within reach of it, on a real
 * SQLite graph: its own relationships a kind at a time, and every entity
 * reached once, by the shortest way, however many ways lead to it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Entity, EntityType, Relationship, RelationType } from '@recurrsive/core';
import { createSqliteClient, type SqliteGraphClient } from '../../providers/sqlite.js';
import { DEPENDENCE } from '../../providers/types.js';

const now = '2026-12-23T00:00:00.000Z';
let n = 0;
const id = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const entity = (type: EntityType, qualified: string): Entity => ({
  id: id(), type, name: qualified.split(/[/#]/).pop()!, qualified_name: qualified, source: 'test',
  source_location: { file: qualified.split('#')[0]! }, properties: { of: qualified }, tags: [], created_at: now, updated_at: now, last_seen_at: now,
});
const rel = (type: RelationType, from: Entity, to: Entity): Relationship =>
  ({ id: id(), type, source_id: from.id, target_id: to.id, properties: { by: type }, confidence: 1, source: 'test', created_at: now, updated_at: now });

/** db.ts holds two functions, imports a package, and is imported by 45 files; one of them imports another. */
const repo = entity('repository', 'app');
const db = entity('file', 'src/db.ts');
const open = entity('function', 'src/db.ts#open');
const close = entity('function', 'src/db.ts#close');
const pg = entity('dependency', 'npm:pg');
// Stored last to first: the order they come back in is their names', not the order they were written in
const users = Array.from({ length: 45 }, (_, i) => entity('file', `src/user-${String(45 - i).padStart(2, '0')}.ts`));
const alone = entity('document', 'docs/alone.md');

/** Eighteen layers of six files, each importing every file of the next: 6^17 ways from the first to the last. */
const layers = Array.from({ length: 18 }, (_, l) => Array.from({ length: 6 }, (_, i) => entity('file', `dense/${String(l).padStart(2, '0')}-${i}.ts`)));

/** An entity taken out of a graph, with its relationships. */
async function forget(graph: SqliteGraphClient, gone: string): Promise<void> {
  await graph.query('DELETE FROM relationships WHERE source_id = $id OR target_id = $id', { id: gone });
  await graph.query('DELETE FROM entities WHERE id = ?', [gone]);
}

let client: SqliteGraphClient;

beforeAll(async () => {
  client = await createSqliteClient({ path: ':memory:' }, true);
  const relationships = [
    rel('contains', repo, db), ...users.map((u) => rel('contains', repo, u)),
    rel('contains', db, open), rel('contains', db, close), rel('imports', db, pg),
    ...users.map((u) => rel('imports', u, db)),
    rel('imports', users[0]!, users[1]!), // between two entities next to db.ts: not a relationship of db.ts
    ...layers.slice(0, -1).flatMap((layer, l) => layer.flatMap((from) => layers[l + 1]!.map((to) => rel('imports', from, to)))),
  ];
  await client.upsertMany([repo, db, open, close, pg, ...users, alone, ...layers.flat()], relationships);
});

afterAll(async () => {
  await client.dispose();
});

describe('named', () => {
  const told = async (word: string) => {
    const { entity: one, candidates, more } = await client.named(word);
    return one ? one.qualified_name : [candidates.map((e) => e.qualified_name), more];
  };

  it('finds an entity by its id, its path or qualified name, the first characters of its id, its name or the end of its path', async () => {
    expect(await told(db.id)).toBe('src/db.ts');
    expect(await told('src/db.ts')).toBe('src/db.ts');
    expect(await told('src/db.ts#open')).toBe('src/db.ts#open');
    expect(await told('db.ts')).toBe('src/db.ts');
    expect(await told(' open ')).toBe('src/db.ts#open');
    expect(await told('npm:pg')).toBe('npm:pg');
    const known = entity('file', 'src/known.ts');
    await client.upsertMany([{ ...known, id: 'abcdef01-0000-4000-8000-000000000000' }], []);
    for (const start of ['abcdef01', 'ABCDEF01-0000']) expect(await told(start)).toBe('src/known.ts');
    await forget(client, 'abcdef01-0000-4000-8000-000000000000');
  });

  it('gives those a word could mean when there are several, and picks none', async () => {
    const others = [entity('file', 'src/lib/config.ts'), entity('file', 'src/config.ts'), entity('file', 'test/lib/config.ts')];
    await client.upsertMany(others, []);
    // Its whole path names one, though others end with it
    expect(await told('src/config.ts')).toBe('src/config.ts');
    expect(await told('lib/config.ts')).toEqual([['src/lib/config.ts', 'test/lib/config.ts'], false]);
    expect((await told('config.ts') as [string[], boolean])[0].sort()).toEqual(['src/config.ts', 'src/lib/config.ts', 'test/lib/config.ts']);
    // The ids of this graph all begin alike: the first ten, and that there are more
    const [shown, more] = await told('00000000') as [string[], boolean];
    expect([shown.length, more]).toEqual([10, true]);
    for (const e of others) await forget(client, e.id);
  });

  it('finds a name among many that differ from it only in case, and what a path ends with inside a file', async () => {
    const lower = Array.from({ length: 30 }, (_, i) => entity('function', `src/r/${i}.ts#router`));
    const upper = entity('class', 'src/r/z.ts#Router');
    const method = { ...entity('function', 'src/r/z.ts#Router.open'), name: 'open' };
    await client.upsertMany([...lower, upper, method], []);
    expect(await told('Router')).toBe('src/r/z.ts#Router');
    expect((await told('router') as [string[], boolean])[1]).toBe(true);
    expect(await told('r/z.ts#Router.open')).toBe('src/r/z.ts#Router.open');
    for (const e of [...lower, upper, method]) await forget(client, e.id);
  });

  it('says nothing has a name that is only part of one', async () => {
    for (const word of ['', '  ', 'b.ts', 'src', 'no-such-file.ts', 'deadbeef', '%', "'"]) expect(await told(word), word).toEqual([[], false]);
  });
});

describe('connections', () => {
  it('gives an entity\'s own relationships, a kind at a time, with how many there are and the first of them by name', async () => {
    const kinds = await client.connections(db.id);
    expect(kinds.map((k) => [k.label, k.type, k.direction, k.total, k.connections.length])).toEqual([
      ['Contains', 'contains', 'out', 2, 2],
      ['Contained in', 'contains', 'in', 1, 1],
      ['Imports', 'imports', 'out', 1, 1],
      ['Imported by', 'imports', 'in', 45, 20],
    ]);
    expect(kinds[0]!.connections.map((c) => c.entity.qualified_name)).toEqual(['src/db.ts#close', 'src/db.ts#open']);
    expect(kinds[3]!.connections.map((c) => c.entity.qualified_name)).toEqual(Array.from({ length: 20 }, (_, i) => `src/user-${String(i + 1).padStart(2, '0')}.ts`));
    // Each with its own relationship and the whole entity at its other end, neither read as the other
    for (const kind of kinds) {
      for (const { relationship, entity: other } of kind.connections) {
        expect(relationship).toMatchObject({ type: kind.type, properties: { by: kind.type }, ...(kind.direction === 'out' ? { source_id: db.id, target_id: other.id } : { source_id: other.id, target_id: db.id }) });
        expect(other.properties).toEqual({ of: other.qualified_name });
      }
    }
  });

  it('reads the rest of a kind a page at a time, each entity once', async () => {
    const seen: string[] = [];
    for (let offset = 0; ; offset += 20) {
      const [kind, ...others] = await client.connections(db.id, { direction: 'in', type: 'imports', limit: 20, offset });
      expect(others).toEqual([]);
      expect(kind!.total).toBe(45);
      if (kind!.connections.length === 0) break;
      seen.push(...kind!.connections.map((c) => c.entity.id));
    }
    expect(seen).toHaveLength(45);
    expect(new Set(seen)).toEqual(new Set(users.map((u) => u.id)));
  });

  it('gives a large kind in the same order, wherever its names lie among all the others', async () => {
    const big = await createSqliteClient({ path: ':memory:' }, true);
    try {
      const all = entity('repository', 'all');
      const late = entity('dependency', 'npm:late');
      const none = entity('dependency', 'npm:none');
      // Written in no order: 3,000 names, all of them in the repository, the last 1,200 of them importing one package
      const files = Array.from({ length: 3000 }, (_, i) => entity('file', `src/${String((i * 7919) % 3000).padStart(4, '0')}.ts`));
      const byName = [...files].sort((a, b) => (a.qualified_name < b.qualified_name ? -1 : 1)).map((f) => f.qualified_name);
      const importers = files.filter((f) => f.qualified_name >= byName[1800]!);
      await big.upsertMany([all, late, none, ...files], [...files.map((f) => rel('contains', all, f)), ...importers.map((f) => rel('imports', f, late))]);
      const names = async (id: string, limit: number, offset: number) => (await big.connections(id, { limit, offset }))[0]!.connections.map((c) => c.entity.qualified_name);
      for (const [limit, offset] of [[20, 0], [20, 1500], [200, 2900], [20, 3000]] as const) {
        expect(await names(all.id, limit, offset), `all ${offset}`).toEqual(byName.slice(offset, offset + limit));
        expect(await names(late.id, limit, offset), `late ${offset}`).toEqual(byName.slice(1800).slice(offset, offset + limit));
      }
    } finally {
      await big.dispose();
    }
  });

  it('counts without reading, and says nothing of an entity connected to nothing', async () => {
    expect((await client.connections(db.id, { limit: 0 })).map((k) => [k.label, k.total, k.connections])).toEqual([
      ['Contains', 2, []], ['Contained in', 1, []], ['Imports', 1, []], ['Imported by', 45, []],
    ]);
    expect((await client.connections(db.id, { direction: 'out', limit: 0 })).map((k) => k.label)).toEqual(['Contains', 'Imports']);
    expect(await client.connections(alone.id)).toEqual([]);
    expect(await client.connections('no-such-entity')).toEqual([]);
  });
});

describe('reach', () => {
  const IMPORTS = { direction: 'out', types: ['imports'] } as const;

  it('follows relationships of the types asked for, the way asked for', async () => {
    const uses = await client.reach(users[0]!.id, IMPORTS);
    expect(uses.entities.map((e) => [e.qualified_name, uses.hops[e.id]])).toEqual([
      ['src/user-45.ts', 0], ['src/db.ts', 1], ['src/user-44.ts', 1], ['npm:pg', 2],
    ]);
    const usedBy = await client.reach(pg.id, { direction: 'in', types: ['imports'] });
    expect(usedBy.entities.map((e) => e.qualified_name)).toEqual(['npm:pg', 'src/db.ts', ...users.map((u) => u.qualified_name).sort()]);
    // Both ways and every type: all that is connected, however
    expect((await client.reach(open.id)).entities).toHaveLength(1 + 1 + 2 + 1 + 1 + 45 - 1);
    expect((await client.reach(alone.id)).entities.map((e) => e.id)).toEqual([alone.id]);
    expect(await client.reach('no-such-entity')).toEqual({ entities: [], hops: {}, via: {}, truncated: false });
  });

  it('says which entity each was reached from: followed back, a shortest chain', async () => {
    const { via, hops } = await client.reach(users[0]!.id, IMPORTS);
    expect([pg.id, via[pg.id], via[via[pg.id]!], via[users[0]!.id]]).toEqual([pg.id, db.id, users[0]!.id, undefined]);
    expect(hops[pg.id]).toBe(2);
  });

  it('visits each entity once, however many ways lead to it', async () => {
    const [first, last] = [layers[0]![0]!, layers[17]![0]!];
    const started = performance.now();
    const down = await client.reach(first.id, IMPORTS);
    const up = await client.reach(last.id, { direction: 'in', types: ['imports'] });
    // By every way (6^17 of them) neither would ever answer; the time only has to tell the two apart
    expect(performance.now() - started).toBeLessThan(5000);
    expect(down.entities).toHaveLength(1 + 17 * 6);
    expect(up.entities).toHaveLength(1 + 17 * 6);
    expect(down.hops[last.id]).toBe(17);
    expect(up.hops[first.id]).toBe(17);
  });

  it('stops at the depth and at the limit asked for, and says when the limit left entities out', async () => {
    const first = layers[0]![0]!;
    const near = await client.reach(first.id, { ...IMPORTS, depth: 2 });
    expect([near.entities.length, near.truncated, Math.max(...Object.values(near.hops))]).toEqual([13, false, 2]);
    const few = await client.reach(first.id, { ...IMPORTS, limit: 10 });
    expect([few.entities.length, few.truncated, few.hops[few.entities[9]!.id]]).toEqual([10, true, 2]);
    const all = await client.reach(first.id, { ...IMPORTS, depth: 2, limit: 13 });
    expect([all.entities.length, all.truncated]).toEqual([13, false]);
  });

  it('is what a neighbourhood is made of: the same entities, at the same distances', async () => {
    const [reached, around] = [await client.reach(db.id, { depth: 2, limit: 30 }), await client.getNeighbors(db.id, 2, { limit: 30 })];
    expect(around.hops).toEqual(reached.hops);
    expect(around.truncated).toBe(true);
  });
});

describe('the entities, listed', () => {
  const EVERY = 1 + 1 + 2 + 1 + 45 + 1 + 18 * 6;

  it('begin with what the most depends on, each with how many entities depend on it, then by type and as they were stored', async () => {
    const { data, total } = await client.listEntities();
    expect(total).toBe(EVERY);
    expect(data).toHaveLength(EVERY);
    // db.ts is imported by 45 files; the files of 17 dense layers by 6 each; the package by db.ts, and one user file by another
    expect(data[0]).toMatchObject({ qualified_name: 'src/db.ts', dependents: 45 });
    expect(data.slice(1, 103).every((e) => e.type === 'file' && e.qualified_name.startsWith('dense/') && e.dependents === 6)).toBe(true);
    expect(data.slice(103, 105).map((e) => [e.qualified_name, e.dependents])).toEqual([['npm:pg', 1], ['src/user-44.ts', 1]]);
    // then what nothing depends on: by type, and within a type as they were stored
    const rest = data.slice(105);
    expect(rest.every((e) => e.dependents === 0)).toBe(true);
    expect(rest.map((e) => e.type)).toEqual([...rest.map((e) => e.type)].sort());
    expect(rest.filter((e) => e.type === 'function').map((e) => e.name)).toEqual(['open', 'close']);
    expect(new Set(data.map((e) => e.id)).size).toBe(EVERY);
  });

  it('count as an entity\'s own page does: its dependents are those its incoming relationships of dependence come from', async () => {
    const { data } = await client.listEntities();
    for (const e of [data[0]!, data[1]!, data[103]!, data[104]!, data.at(-1)!]) {
      const incoming = (await client.connections(e.id, { direction: 'in', limit: 0 })).filter((kind) => DEPENDENCE.includes(kind.type));
      expect(incoming.reduce((n, kind) => n + kind.total, 0), e.qualified_name).toBe(e.dependents);
    }
    // where a thing lies is not what depends on it: the repository contains 46 files and nothing depends on it
    expect(data.find((e) => e.qualified_name === 'app')!.dependents).toBe(0);
  });

  it('are the same list a page at a time, through what is depended on and past it, each entity once', async () => {
    const whole = (await client.listEntities()).data.map((e) => e.id);
    for (const size of [7, 50, 104, 105, 106]) {
      const paged: string[] = [];
      for (let offset = 0; offset < EVERY; offset += size) {
        const page = await client.listEntities({ limit: size, offset });
        expect(page.total).toBe(EVERY);
        expect(page.data.length).toBe(Math.min(size, EVERY - offset));
        paged.push(...page.data.map((e) => e.id));
      }
      expect(paged, `pages of ${size}`).toEqual(whole);
    }
    expect((await client.listEntities({ limit: 10, offset: EVERY + 5 })).data).toEqual([]);
    expect((await client.listEntities({ limit: 0 })).data).toEqual([]);
  });

  it('of one type begin with the most depended on of that type, and stand in stored order where nothing depends on any', async () => {
    const files = await client.listEntities({ type: 'file', limit: 2 });
    expect(files.total).toBe(1 + 45 + 18 * 6);
    expect(files.data.map((e) => [e.qualified_name, e.dependents])).toEqual([['src/db.ts', 45], ['dense/01-0.ts', 6]]);
    const functions = await client.listEntities({ type: 'function' });
    expect(functions).toMatchObject({ total: 2, data: [{ name: 'open', dependents: 0 }, { name: 'close', dependents: 0 }] });
    // past the last depended-on file, the rest of the files as they were stored
    const past = await client.listEntities({ type: 'file', limit: 3, offset: 103 });
    expect(past.data.map((e) => [e.qualified_name, e.dependents])).toEqual([['src/user-44.ts', 1], ['src/user-45.ts', 0], ['src/user-43.ts', 0]]);
    expect((await client.listEntities({ type: 'model' })).data).toEqual([]);
  });

  it('leave the order entities are read in bulk as it was: by type, as they were stored', async () => {
    expect((await client.getEntities('function')).map((e) => e.name)).toEqual(['open', 'close']);
    expect((await client.getEntities('file')).slice(0, 2).map((e) => e.qualified_name)).toEqual(['src/db.ts', 'src/user-45.ts']);
  });
});

/**
 * The count a listing orders by is kept on each entity as its relationships
 * are written (migration 006). Held here against the relationships
 * themselves, after every kind of write the store has.
 */
describe('how many depend on an entity, kept with it', () => {
  let graph: SqliteGraphClient;
  const kept = async (): Promise<Record<string, number>> => Object.fromEntries(
    (await graph.query('SELECT qualified_name AS name, dependents AS n FROM entities WHERE dependents <> 0 ORDER BY qualified_name') as Array<{ name: string; n: number }>).map((r) => [r.name, r.n]));
  /** The same, counted from the relationships as they stand. */
  const counted = async (): Promise<Record<string, number>> => Object.fromEntries(
    (await graph.query(
      `SELECT e.qualified_name AS name, COUNT(DISTINCT r.source_id) AS n FROM relationships r JOIN entities e ON e.id = r.target_id
       WHERE r.type IN (${DEPENDENCE.map(() => '?').join(', ')}) GROUP BY e.id ORDER BY e.qualified_name`, DEPENDENCE) as Array<{ name: string; n: number }>).map((r) => [r.name, r.n]));

  const a = entity('file', 'kept/a.ts');
  const b = entity('file', 'kept/b.ts');
  const c = entity('file', 'kept/c.ts');
  const lib = entity('dependency', 'npm:kept');
  const model = entity('model', 'model:kept');
  const ab = rel('imports', a, b);
  const cb = rel('imports', c, b);
  const aLib = rel('imports', a, lib);

  beforeAll(async () => {
    graph = await createSqliteClient({ path: ':memory:' }, true);
  });
  afterAll(async () => {
    await graph.dispose();
  });

  it('counts each entity that depends on it once, by whatever kinds, and nothing that only contains or refers to it', async () => {
    await graph.upsertMany([a, b, c, lib, model], [ab, cb, aLib, rel('depends_on', a, lib), rel('contains', a, c), rel('references', c, a), rel('uses_model', b, model)]);
    expect(await kept()).toEqual({ 'kept/b.ts': 2, 'model:kept': 1, 'npm:kept': 1 });
    expect(await kept()).toEqual(await counted());
  });

  it('stays what it was when the same relationships are written again, as an analysis writes them', async () => {
    await graph.upsertMany([a, b, c, lib, model], [ab, cb, aLib]);
    expect(await kept()).toEqual({ 'kept/b.ts': 2, 'model:kept': 1, 'npm:kept': 1 });
  });

  it('follows a relationship that is removed, one of two kinds between the same two included', async () => {
    await graph.query('DELETE FROM relationships WHERE id = ?', [cb.id]);
    expect(await kept()).toEqual({ 'kept/b.ts': 1, 'model:kept': 1, 'npm:kept': 1 });
    // a.ts depends on the package by two kinds: without one of them it still does
    await graph.query('DELETE FROM relationships WHERE id = ?', [aLib.id]);
    expect(await kept()).toEqual({ 'kept/b.ts': 1, 'model:kept': 1, 'npm:kept': 1 });
    expect(await kept()).toEqual(await counted());
  });

  it('follows a relationship that comes to point elsewhere, or to be of another kind', async () => {
    await graph.upsertMany([], [{ ...ab, target_id: c.id }]);
    expect(await kept()).toEqual({ 'kept/c.ts': 1, 'model:kept': 1, 'npm:kept': 1 });
    await graph.upsertMany([], [{ ...ab, target_id: c.id, type: 'references' }]);
    expect(await kept()).toEqual({ 'model:kept': 1, 'npm:kept': 1 });
    await graph.upsertMany([], [ab]);
    expect(await kept()).toEqual({ 'kept/b.ts': 1, 'model:kept': 1, 'npm:kept': 1 });
    expect(await kept()).toEqual(await counted());
  });

  it('follows an entity that is deleted with its relationships, and a statement handed to the store', async () => {
    // b.ts used the model: with b.ts gone, nothing does
    await forget(graph, b.id);
    expect(await kept()).toEqual({ 'npm:kept': 1 });
    await graph.query('DELETE FROM relationships WHERE target_id = ?', [lib.id]);
    expect(await kept()).toEqual({});
    expect(await counted()).toEqual({});
  });

  it('follows a snapshot: what it brings, and what it no longer holds', async () => {
    const d = entity('file', 'kept/d.ts');
    await graph.syncSnapshot('test', [a, c, d, lib], [rel('imports', a, d), rel('imports', c, d), rel('imports', d, lib)]);
    expect(await kept()).toEqual({ 'kept/d.ts': 2, 'npm:kept': 1 });
    // the next analysis no longer finds c.ts, and writes what it still finds under ids of its own: a.ts imports d.ts as before
    await graph.syncSnapshot('test', [a, d, lib], [rel('imports', a, d), rel('imports', d, lib)]);
    expect(await kept()).toEqual({ 'kept/d.ts': 1, 'npm:kept': 1 });
    expect(await counted()).toEqual(await kept());
  });
});
