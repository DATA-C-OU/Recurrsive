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

describe('a loop that only waits between its iterations awaits no work', () => {
  // Found on Recurrsive itself: the turn it gives the runtime every twenty files was reported as work to run together
  let paced = '';
  const lines = (source: string, ...markers: string[]): number[] => markers.map((marker) => source.split('\n').findIndex((l) => l.includes(marker)) + 1);
  const TYPESCRIPT = [
    'declare function sleep(ms: number): Promise<void>;',
    'declare function turn(): Promise<void>;',
    'declare function send(to: string): Promise<void>;',
    'declare function next(): Promise<string>;',
    'declare const limiter: { acquire(): Promise<void> };',
    'export async function givesATurn(people: string[]) {',
    '  for (const [at, p] of people.entries()) { if (at % 20 === 19) await turn(); console.log(p); } // a turn',
    '}',
    'export async function throttled(people: string[]) {',
    '  for (const p of people) { await sleep(50); console.log(p); } // a pause',
    '}',
    'export async function limited(people: string[]) {',
    '  for (const p of people) { await limiter.acquire(); console.log(p); } // room',
    '}',
    'export async function pacedWork(people: string[]) {',
    '  for (const p of people) { await sleep(50); await send(p); } // work of the iteration',
    '}',
    'export async function* stamps(people: string[]) {',
    '  for (const p of people) yield await next(); // yields each in order',
    '}',
    'export async function usesWhatItAwaits(count: number) {',
    '  const out: string[] = [];',
    '  for (let i = 0; i < count; i++) out.push(await next()); // its value is used',
    '  return out;',
    '}',
  ].join('\n');
  const PYTHON = [
    'import asyncio',
    '',
    'async def gives_a_turn(items):',
    '    for at, item in enumerate(items):  # a turn',
    '        if at % 20 == 19:',
    '            await asyncio.sleep(0)',
    '        print(item)',
    '',
    'async def paced_work(items):',
    '    for item in items:  # work of the iteration',
    '        await asyncio.sleep(1)',
    '        await send(item)',
    '',
    'async def uses_what_it_awaits(count):',
    '    out = []',
    '    for _ in range(count):  # its value is used',
    '        out.append(await fetch_next())',
    '    return out',
    '',
    'async def works_on_what_the_body_binds(paths):',
    '    for path in paths:  # what the body binds',
    '        job = make_job(path)',
    '        await job.run()',
    '',
    'async def drains(queue):',
    '    while queue:  # a while loop polls or drains',
    '        await queue.pop().run()',
    '',
    'async def polls(job, tries):',
    '    for attempt in range(tries):  # returns when ready',
    '        state = await job.state(attempt)',
    '        if state == "done":',
    '            return state',
    '',
    'async def pages(fetch, count):',
    '    cursor = None',
    '    for _ in range(count):  # each call needs the one before',
    '        cursor = await fetch(cursor)',
    '',
    'async def one_connection(rows, db):',
    '    for row in rows:  # one connection',
    '        await db.execute("insert", row)',
    '',
    'async def handed_a_connection(pool, rows):',
    '    async with pool.acquire() as link:',
    '        for row in rows:  # what the context manager handed over',
    '            await link.execute("insert", row)',
    '',
    'async def dedupes(ids):',
    '    seen = set()',
    '    for item in ids:  # depends on the ones before',
    '        seen.add(item)',
    '        await fetch_user(item)',
    '',
    'async def counts(self, ids):',
    '    for item in ids:  # writes through self',
    '        self.done += 1',
    '        await fetch_user(item)',
    '',
    'async def batched(chunks):',
    '    for chunk in chunks:  # batches already',
    '        await asyncio.gather(*[fetch_user(x) for x in chunk])',
    '',
    'async def few(a, b):',
    '    for name in [a, b]:  # two items written out',
    '        await fetch_user(name)',
    '',
    'async def stamps(frames):',
    '    for frame in frames:  # yields each in order',
    '        yield await stamp(frame)',
    '',
    'async def streamed(source):',
    '    async for item in source:  # sequencing asked for',
    '        await handle(item)',
  ].join('\n');

  beforeAll(async () => {
    paced = await mkdtemp(join(tmpdir(), 'recurrsive-paced-'));
    await mkdir(join(paced, 'src'), { recursive: true });
    await mkdir(join(paced, 'app'), { recursive: true });
    await writeFile(join(paced, 'package.json'), JSON.stringify({ name: 'paced' }));
    await writeFile(join(paced, 'src/paced.ts'), TYPESCRIPT);
    await writeFile(join(paced, 'app/paced.py'), PYTHON);
  });
  afterAll(() => rm(paced, { recursive: true, force: true }));

  it('in TypeScript and in Python: a turn, a pause and a wait for room are not reported; work paced by one is. Python loops are read as TypeScript ones: only those whose iterations are independent', async () => {
    const facts = await extractFacts(paced);
    const flaggedIn = (file: string): number[] => facts.performance.filter((p) => p.kind === 'await_in_loop' && p.loc.file === file).map((p) => p.loc.line).sort((a, b) => a - b);
    expect(flaggedIn('src/paced.ts')).toEqual(lines(TYPESCRIPT, 'work of the iteration', 'its value is used'));
    expect(flaggedIn('app/paced.py')).toEqual(lines(PYTHON, 'work of the iteration', 'its value is used', 'what the body binds'));
  });
});

describe('a loop that puts a question to a person', () => {
  const reported = async (file: string, source: string): Promise<string[]> => {
    const root = await mkdtemp(join(tmpdir(), 'recurrsive-questions-'));
    try {
      await writeFile(join(root, file), source);
      const facts = await extractFacts(root);
      const lines = source.split('\n');
      return facts.performance.filter((p) => p.kind === 'await_in_loop').map((p) => lines[p.loc.line - 1]!.trim());
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };

  it('waits for each answer: there is one person, at one terminal, whichever package asks them', async () => {
    expect(await reported('wizard.ts', [
      "import { createInterface } from 'node:readline/promises';",
      "import prompts from 'prompts';",
      "import { confirm } from '@inquirer/prompts';",
      'declare const store: { save(row: unknown): Promise<void>; question(id: string): Promise<string> };',
      'declare const vscode: { window: { showInputBox(o: object): Promise<string> } };',
      'const lines = createInterface({ input: process.stdin });',
      'async function settle(card: string) { const yes = await lines.question(card); await store.save([card, yes]); }',
      'const ask = (card: string) => new Promise<string>((resolve) => { lines.question(card).then(resolve); });',
      'export async function wizard(cards: string[]) {',
      '  for (const c of cards) await settle(c);',
      '  for (const c of cards) store.save(await ask(c));',
      '  for (const c of cards) store.save(await prompts({ message: c }));',
      '  for (const c of cards) if (await confirm({ message: c })) store.save(c);',
      '  for (const c of cards) store.save(await vscode.window.showInputBox({ prompt: c }));',
      '  for (const c of cards) await store.save(c);',
      '}',
    ].join('\n'))).toEqual(['for (const c of cards) await store.save(c);']);
  });

  it('is told from one that only has the name: a file that reads no terminal asks nobody', async () => {
    expect(await reported('quiz.ts', [
      'declare const api: { question(id: string): Promise<string> };',
      'export async function load(ids: string[]) {',
      '  const all = [];',
      '  for (const id of ids) all.push(await api.question(id));',
      '  return all;',
      '}',
    ].join('\n'))).toEqual(['for (const id of ids) all.push(await api.question(id));']);
  });

  it('in Python as well', async () => {
    expect(await reported('wizard.py', [
      'import asyncio',
      'from aioconsole import ainput',
      '',
      'async def ask(card):',
      '    return await asyncio.to_thread(input, card)',
      '',
      'async def wizard(cards, session, store):',
      '    for card in cards:',
      '        await store.save(await ask(card))',
      '    for c in cards:',
      '        await store.save(await ainput(c))',
      '    for item in cards:',
      '        await store.save(await session.prompt_async(item))',
      '    for row in cards:',
      '        await store.save(row)',
    ].join('\n'))).toEqual(['for row in cards:']);
  });
});
