/**
 * One behavioural contract for every IServerStore backend.
 *
 * SQLite always runs. PostgreSQL runs when TEST_DATABASE_URL points at a
 * disposable database (CI provides one); each run uses its own table names
 * so concurrent runs cannot collide.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SqliteServerStore, PostgresServerStore, type IServerStore } from '../store.js';

const backends: Array<[string, () => IServerStore]> = [['sqlite', () => new SqliteServerStore(':memory:')]];
const pgUrl = process.env['TEST_DATABASE_URL'];
if (pgUrl) backends.push(['postgres', () => new PostgresServerStore(pgUrl)]);

describe.each(backends)('IServerStore contract — %s', (name, make) => {
  let store: IServerStore;
  const run = randomUUID().slice(0, 8);
  const t = (table: string) => `${table}_${run}`;

  beforeAll(async () => {
    store = make();
    await store.initialize();
  });

  afterAll(async () => {
    for (const table of ['kv', 'list', 'log', 'claims', 'nul', 'json']) await store.clear(t(table));
    await store.close();
  });

  it(`reports its backend (${name})`, () => {
    expect(store.backend).toBe(name);
  });

  it('get/set/has/delete round-trip and upsert in place', async () => {
    expect(await store.get(t('kv'), 'a')).toBeNull();
    await store.set(t('kv'), 'a', { n: 1 });
    await store.set(t('kv'), 'a', { n: 2 });
    expect(await store.get(t('kv'), 'a')).toEqual({ n: 2 });
    expect(await store.has(t('kv'), 'a')).toBe(true);
    expect(await store.count(t('kv'))).toBe(1);
    expect(await store.delete(t('kv'), 'a')).toBe(true);
    expect(await store.delete(t('kv'), 'a')).toBe(false);
    expect(await store.has(t('kv'), 'a')).toBe(false);
  });

  it('preserves JSON values exactly', async () => {
    const value = { s: 'é ✓ "quoted"', n: 1.5, b: false, nil: null, arr: [1, 'two', { three: 3 }], nested: { deep: { x: [] } } };
    await store.set(t('json'), 'v', value);
    expect(await store.get(t('json'), 'v')).toEqual(value);
  });

  it('stores strings containing NUL characters', async () => {
    await store.set(t('nul'), 'x', { snippet: 'a\u0000b' });
    const got = await store.get<{ snippet: string }>(t('nul'), 'x');
    expect(got?.snippet).toMatch(/^a.b$/);
  });

  it('keeps insertion order for appends, newest first in recent(), even within one millisecond', async () => {
    for (let i = 0; i < 25; i++) await store.append(t('log'), { i });
    const recent = await store.recent<{ i: number }>(t('log'), 5);
    expect(recent.map((r) => r.i)).toEqual([24, 23, 22, 21, 20]);
    const all = await store.all<{ i: number }>(t('log'));
    expect(all.map((r) => r.i)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    const entries = await store.entries<{ i: number }>(t('log'));
    expect(entries[0]![1]).toEqual({ i: 0 });
  });

  it('trim keeps exactly the newest N', async () => {
    const removed = await store.trim(t('log'), 10);
    expect(removed).toBe(15);
    const left = await store.all<{ i: number }>(t('log'));
    expect(left.map((r) => r.i)).toEqual(Array.from({ length: 10 }, (_, i) => i + 15));
  });

  it('lists with pagination, total and both orders', async () => {
    for (let i = 0; i < 7; i++) await store.set(t('list'), `id-${i}`, { i });
    const page = await store.list<{ i: number }>(t('list'), { limit: 3, offset: 0, order: 'asc' });
    expect(page.total).toBe(7);
    expect(page.data.map((r) => r.i)).toEqual([0, 1, 2]);
    const desc = await store.list<{ i: number }>(t('list'), { limit: 3, offset: 3, order: 'desc' });
    expect(desc.data.map((r) => r.i)).toEqual([3, 2, 1]);
    // unknown sort columns fall back safely
    const safe = await store.list<{ i: number }>(t('list'), { orderBy: 'id; DROP TABLE kv_store' as never });
    expect(safe.total).toBe(7);
  });

  it('insertIfAbsent lets exactly one of many concurrent claims win', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => store.insertIfAbsent(t('claims'), 'admin', { by: i })));
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = results.indexOf(true);
    expect(await store.get(t('claims'), 'admin')).toEqual({ by: winner });
  });

  it('clear empties only the named table', async () => {
    await store.set(t('kv'), 'keep', { k: 1 });
    await store.clear(t('list'));
    expect(await store.count(t('list'))).toBe(0);
    expect(await store.count(t('kv'))).toBe(1);
  });
});
