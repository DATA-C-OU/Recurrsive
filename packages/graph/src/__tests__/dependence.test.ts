import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Entity, EntityType, Relationship, RelationType } from '@recurrsive/core';
import { createGraphClient } from '../client.js';
import { dependence, isRecorded, unnamedWords } from '../dependence.js';
import type { ExtendedGraphClient } from '../index.js';

const NOW = '2026-01-01T00:00:00.000Z';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let graph: ExtendedGraphClient;
let made = 0;

const entity = (n: number, type: EntityType, name: string): Entity => ({ id: id(n), type, name: name.split(/[/#]/).pop()!, qualified_name: name, properties: {}, tags: [], source: 'test', created_at: NOW, updated_at: NOW, last_seen_at: NOW });
const link = (from: number, to: number, type: RelationType): Relationship => ({ id: id(1000 + made++), type, source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'test', created_at: NOW, updated_at: NOW });

beforeEach(async () => {
  graph = await createGraphClient({ provider: 'sqlite', sqlitePath: ':memory:' });
  // main → server → db → pg (a package); a function in db; one nothing holds
  const entities = [entity(1, 'file', 'src/main.ts'), entity(2, 'file', 'src/server.ts'), entity(3, 'file', 'src/db.ts'), entity(4, 'dependency', 'pg'), entity(5, 'function', 'src/db.ts#connect'), entity(6, 'function', 'loose')];
  await graph.upsertMany(entities, [link(1, 2, 'imports'), link(2, 3, 'imports'), link(3, 4, 'depends_on'), link(3, 5, 'contains')]);
});
afterEach(async () => {
  await graph.dispose();
});

const of = async (n: number): Promise<Entity> => (await graph.getEntity(id(n)))!;

describe('dependence', () => {
  it('counts what depends on an entity, directly and through others, and names the nearest', async () => {
    const affected = await dependence(graph, await of(4), 'in');
    expect(affected).toMatchObject({ direction: 'in', notes: [], direct: 1, all: 3, by_type: [{ type: 'file', count: 3 }] });
    expect(affected.nearest.map(({ entity: e, steps }) => [e.qualified_name, steps])).toEqual([['src/db.ts', 1], ['src/server.ts', 2], ['src/main.ts', 3]]);
    expect(affected).not.toHaveProperty('chain');
    // The counts are of all; only the names are fewer
    expect(await dependence(graph, await of(4), 'in', { limit: 1 })).toMatchObject({ all: 3, nearest: [{ steps: 1 }] });
  });

  it('gives the shortest way to another, null when none leads there, and one step when they are the same', async () => {
    const chain = async (from: number, to: number) => (await dependence(graph, await of(from), 'out', { to: await of(to) })).chain?.map((e) => e.qualified_name) ?? null;
    expect(await chain(1, 4)).toEqual(['src/main.ts', 'src/server.ts', 'src/db.ts', 'pg']);
    expect(await chain(4, 1)).toBeNull();
    expect(await chain(2, 2)).toEqual(['src/server.ts']);
  });

  it('answers for the file of what is inside one, and says so; for what no file holds, says that nothing is recorded', async () => {
    const inside = await dependence(graph, await of(5), 'in');
    expect(inside).toMatchObject({ entity: { qualified_name: 'src/db.ts' }, direct: 1, notes: [expect.stringMatching(/^connect is a function; .* so this answers for its file, src\/db\.ts\./)] });
    const loose = await dependence(graph, await of(6), 'out', { to: await of(4) });
    expect(isRecorded(loose)).toBe(false);
    expect(loose).toMatchObject({ all: 0, chain: null, notes: [expect.stringContaining('no file contains it')] });
    // Nor when it is the other end that nothing holds
    expect(await dependence(graph, await of(1), 'out', { to: await of(6) })).toMatchObject({ chain: null, notes: [expect.stringContaining('no file contains it')] });
  });
});

describe('a word that names no one entity', () => {
  it('says so, or says those it could mean', async () => {
    expect(unnamedWords('x', { entity: null, candidates: [], more: false }, 'search finds them').says).toBe('Entity not found: x. Name it by its path, its qualified name or its id; search finds them.');
    expect(unnamedWords('x', { entity: null, candidates: [await of(1), await of(2)], more: true }, '').says).toMatch(/^"x" could be any of more than 2 entities\./);
  });
});
