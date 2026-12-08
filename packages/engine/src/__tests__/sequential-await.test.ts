/**
 * "Independent async calls awaited one at a time": only loops whose
 * iterations are truly independent. From an audit against the code, where
 * half the flagged loops were not: queries on one connection or transaction
 * (they run in order whatever the caller does), iterations that change an
 * outer collection in place (a `seen` set), and loops that already batch
 * with Promise.all. Real extraction on a real file.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../index.js';

let dir = '';
let flagged: number[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-sequential-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'sequential' }));
  await writeFile(join(dir, 'src/jobs.ts'), [
    'declare function fetchUser(id: string): Promise<unknown>;',
    'declare const client: { query(sql: string, args: unknown[]): Promise<void> };',
    'declare function withTenant<T>(id: string, fn: (c: { query(s: string): Promise<void> }) => Promise<T>): Promise<T>;',
    'declare function save(c: unknown, row: unknown): Promise<void>;',
    'export async function independent(ids: string[]) {',
    '  const users = [];',
    '  for (const id of ids) users.push(await fetchUser(id));', // 7: flagged, the calls do not depend on each other
    '  return users;',
    '}',
    'export async function oneConnection(rows: string[]) {',
    "  for (const r of rows) await client.query('insert', [r]);", // 11: one client, the queries run in order anyway
    '}',
    'export async function inATransaction(rows: string[]) {',
    '  await withTenant("t", async (c) => {',
    "    for (const r of rows) await c.query(r);", // 15: the connection the transaction handed over
    '  });',
    '}',
    'export async function handedTheConnection(rows: string[], tx: unknown) {',
    '  for (const r of rows) await save(tx, r);', // 19: passes one transaction to each call
    '}',
    'export async function dedupes(ids: string[]) {',
    '  const seen = new Set<string>();',
    '  for (const id of ids) { if (seen.has(id)) continue; seen.add(id); await fetchUser(id); }', // 23: depends on the ones before
    '}',
    'export async function alreadyBatched(chunks: string[][]) {',
    '  for (const chunk of chunks) await Promise.all(chunk.map(fetchUser));', // 26: batches already
    '}',
    'export async function removeFiles(db: string) {',
    "  for (const suffix of ['', '-wal', '-shm']) await fetchUser(db + suffix);", // 29: three items written out
    '}',
    'declare const ctx: { db: { insert(row: string): { execute(): Promise<void> } }; mail: { send(to: string): Promise<void> } };',
    'export async function connectionHeldByAContext(rows: string[]) {',
    '  for (const r of rows) await ctx.db.insert(r).execute();', // 33: the same connection, held by a property
    '}',
    'export async function connectionHandedAsAProperty(rows: string[]) {',
    '  for (const r of rows) await save(ctx.db, r);', // 36: and handed on as one
    '}',
    'export async function throughAContextWithoutOne(people: string[]) {',
    '  for (const p of people) await ctx.mail.send(p);', // 39: flagged, nothing here is a connection
    '}',
    'export async function typedList(a: string, b: string) {',
    '  for (const [id, kind] of [[a, "x"], [b, "y"]] as const) await fetchUser(id + kind);', // 42: two items written out, typed
    '}',
  ].join('\n'));
  const facts = await extractFacts(dir);
  flagged = facts.performance.filter((p) => p.kind === 'await_in_loop').map((p) => p.loc.line).sort((a, b) => a - b);
});

afterAll(() => rm(dir, { recursive: true, force: true }));

describe('sequential awaits in a loop', () => {
  it('flags a loop whose calls do not depend on each other', () => {
    expect(flagged).toContain(7);
  });

  it('leaves loops whose iterations depend on each other (one connection, a transaction, an outer set), that batch already, or that run over a few written-out items', () => {
    expect(flagged).toEqual([7, 39]);
  });

  it('knows a connection whether a variable or a property holds it, and a written-out list however it is typed', () => {
    for (const line of [33, 36, 42]) expect(flagged, `line ${line}`).not.toContain(line);
    expect(flagged).toContain(39);
  });
});
