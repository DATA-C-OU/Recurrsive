/**
 * A graph on a thread of its own: the same answers, given while the thread
 * that asked goes on; its file written a piece at a time; and what becomes of
 * it when its thread stops.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { GraphError, type Entity, type Relationship } from '@recurrsive/core';
import { createGraphClient } from '../../client.js';
import { createSqliteClient } from '../../providers/sqlite.js';
import type { ExtendedGraphClient } from '../../providers/types.js';

// Real threads, each kept so that a test can end one as the system would
const started = vi.hoisted((): Worker[] => []);
vi.mock('node:worker_threads', async (original) => {
  const real = await original<typeof import('node:worker_threads')>();
  return { ...real, Worker: class extends real.Worker { constructor(...args: ConstructorParameters<typeof Worker>) { super(...args); started.push(this); } } };
});

const at = '2026-12-25T00:00:00.000Z';
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entity = (n: number, over: Partial<Entity> = {}): Entity => ({
  id: id(n), type: 'function', name: `fn${n}`, qualified_name: `src/a.ts#fn${n}`, source: 'test', source_location: { file: 'src/a.ts' },
  properties: { note: 'x'.repeat(200) }, tags: [], created_at: at, updated_at: at, last_seen_at: at, ...over,
});
const calls = (n: number, from: number, to: number): Relationship => ({ id: id(n), type: 'calls', source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'test', created_at: at, updated_at: at });

let dir: string;
let open: ExtendedGraphClient[];
const graph = async (path: string): Promise<ExtendedGraphClient> => {
  const client = await createGraphClient({ provider: 'sqlite', sqlitePath: path, ownThread: true });
  open.push(client);
  return client;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'recurrsive-threaded-'));
  open = [];
});
afterEach(async () => {
  for (const client of open) await client.dispose();
  rmSync(dir, { recursive: true, force: true });
});

/** A query that takes a second or so of SQLite's time and touches no table. */
const SLOW = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4000000) SELECT count(*) AS n FROM n';

describe('a graph on a thread of its own', () => {
  it('answers as the same graph opened here does, and refuses as it does', async () => {
    const path = join(dir, 'graph.db');
    const there = await graph(path);
    await there.upsertMany([entity(1), entity(2), entity(3, { type: 'class', name: 'Three' })], [calls(10, 1, 2), calls(11, 2, 3)]);
    const here = await createSqliteClient({ path });
    try {
      expect(await there.getEntity(id(1))).toEqual(entity(1));
      expect(await there.getEntity('none')).toBeNull();
      for (const ask of [
        (g: ExtendedGraphClient) => g.getEntities('class'), (g: ExtendedGraphClient) => g.getStats(), (g: ExtendedGraphClient) => g.map(),
        (g: ExtendedGraphClient) => g.listEntities({ limit: 2 }), (g: ExtendedGraphClient) => g.searchEntities('fn', { limit: 5 }), (g: ExtendedGraphClient) => g.named('Three'),
        (g: ExtendedGraphClient) => g.connections(id(2)), (g: ExtendedGraphClient) => g.reach(id(1), { direction: 'out' }), (g: ExtendedGraphClient) => g.getNeighbors(id(1), 2, { limit: 2 }),
        (g: ExtendedGraphClient) => g.getRelationships(id(2), 'in'), (g: ExtendedGraphClient) => g.query('SELECT name FROM entities WHERE type = $type', { type: 'class' }),
      ]) expect(await ask(there)).toEqual(await ask(here));
      const refusal = await there.query('SELECT nothing').catch((err: unknown) => err);
      expect(refusal).toBeInstanceOf(GraphError);
      expect(refusal).toMatchObject({ code: 'QUERY_FAILED', message: expect.any(String), cause: expect.stringContaining('nothing') });
    } finally {
      await here.dispose();
    }
  });

  it('leaves the thread that asked free while it works, and answers what it was asked in order', async () => {
    const client = await graph(':memory:');
    let turns = 0;
    const turn = setInterval(() => { turns++; }, 5);
    const slow = client.query(SLOW);
    const after = client.getStats();
    expect(await slow).toEqual([{ n: 4_000_000 }]);
    clearInterval(turn);
    expect(turns).toBeGreaterThan(5);
    expect(await after).toMatchObject({ totalEntities: 0 });
  });

  it('is one of several that share a few threads, each with its own graph', async () => {
    const clients = await Promise.all(Array.from({ length: 6 }, (_, i) => graph(join(dir, `${i}.db`))));
    await Promise.all(clients.map((client, i) => client.upsertMany(Array.from({ length: i + 1 }, (_, n) => entity(n)), [])));
    expect(await Promise.all(clients.map(async (client) => (await client.getStats()).totalEntities))).toEqual([1, 2, 3, 4, 5, 6]);
    await clients[0]!.dispose();
    await expect(clients[0]!.getStats()).rejects.toThrow('The graph is closed');
    expect((await clients[5]!.getStats()).totalEntities).toBe(6);
  });

  it('says why a graph cannot be opened', async () => {
    await expect(createGraphClient({ provider: 'sqlite', sqlitePath: dir, ownThread: true })).rejects.toThrow(GraphError);
  });

  it('gives its file a piece at a time, the graph as it was when it began, whatever is written meanwhile and whoever closes it', async () => {
    const client = await graph(join(dir, 'graph.db'));
    await client.upsertMany(Array.from({ length: 3000 }, (_, i) => entity(i)), [calls(9000, 1, 2)]);
    const pieces: string[] = [];
    for await (const piece of client.export('sample', 'json')) {
      if (pieces.length === 0) {
        await client.syncSnapshot('test', [entity(1)], []);
        expect((await client.getStats()).totalEntities).toBe(1);
        await client.dispose();
      }
      pieces.push(piece);
    }
    expect(pieces.length).toBeGreaterThan(2);
    const file = JSON.parse(pieces.join('')) as { stats: { entity_count: number }; entities: unknown[]; relationships: unknown[] };
    expect([file.stats.entity_count, file.entities.length, file.relationships.length]).toEqual([3000, 3000, 1]);
  });

  it('stops reading when its file is not taken to the end', async () => {
    const client = await graph(join(dir, 'graph.db'));
    await client.upsertMany(Array.from({ length: 3000 }, (_, i) => entity(i)), []);
    for await (const piece of client.export('sample', 'graphml')) {
      expect(piece).toContain('<graphml');
      break;
    }
    // Nothing holds the file any more: a write that needs it to itself goes through
    const db = new Database(join(dir, 'graph.db'));
    expect(db.pragma('wal_checkpoint(TRUNCATE)')).toEqual([expect.objectContaining({ busy: 0 })]);
    db.close();
  });

  it('is opened again when its thread stops; what a graph in memory held is not, and that is said', async () => {
    const path = join(dir, 'graph.db');
    const [kept, lost] = [await graph(path), await graph(':memory:')];
    await kept.upsertMany([entity(1)], []);
    const asked = [kept, lost].map((client) => expect(client.query(SLOW)).rejects.toMatchObject({ code: 'THREAD_STOPPED', message: 'The graph stopped answering: its thread ended' }));
    await vi.waitFor(() => expect(started.length).toBeGreaterThanOrEqual(2));
    await Promise.all([...started.map((thread) => thread.terminate()), ...asked]);
    expect((await kept.getStats()).totalEntities).toBe(1);
    await expect(lost.getStats()).rejects.toMatchObject({ code: 'THREAD_STOPPED' });
  });
});
