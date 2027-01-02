/**
 * "Waits and retries that give up without saying so": a loop bounded by a
 * count of tries, that sleeps and can stop early, after which nothing says
 * that it ran out. Each case below is one met when the rule was judged on
 * real code (the product's own tests before #116, and two other codebases).
 * Real extraction on real files.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../index.js';

let dir = '';
const silent = new Map<string, number[]>();

const SOURCE = [
  "declare function busy(): boolean;",
  "declare function told(): boolean;",
  "declare function events(): string[];",
  "declare function send(): Promise<{ ok: boolean }>;",
  "declare function poll(): Promise<{ done: boolean; error?: string }>;",
  "const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));",
  "export async function idle() {",
  "  for (let i = 0; i < 200 && busy(); i++) await new Promise((r) => setTimeout(r, 25));",   // 8: silent
  "}",
  "export async function finished() {",
  "  for (let i = 0; i < 100; i++) {",                                                       // 11: silent (an error throws, running out does not)
  "    const s = await poll();",
  "    if (s.error) throw new Error(s.error);",
  "    if (s.done) break;",
  "    await sleep(50);",
  "  }",
  "}",
  "export async function finishedOrSays() {",
  "  for (let i = 0; i < 100; i++) {",                                                       // 19: says so after the loop
  "    if ((await poll()).done) return;",
  "    await sleep(50);",
  "  }",
  "  throw new Error('it did not finish');",
  "}",
  "export async function heard() {",
  "  for (let i = 0; i < 300 && !told(); i++) await sleep(10);",                             // 26: returns what it tested
  "  return told();",
  "}",
  "export async function collected(count: number) {",
  "  for (let i = 0; i < 100 && events().length < count; i++) await sleep(20);",             // 30: returns what it tested
  "  return events();",
  "}",
  "export async function retried(max: number) {",
  "  let last = { ok: false };",
  "  for (let attempt = 0; attempt <= max; attempt++) {",                                     // 35: the last try returns its result
  "    last = await send();",
  "    if (last.ok || attempt === max) return last;",
  "    await sleep(1000 * 2 ** attempt);",
  "  }",
  "  return last;",
  "}",
  "export async function status(tries: number): Promise<'sent' | 'lost'> {",
  "  for (let n = 1; n <= tries; n++) {",                                                    // 43: a status after the loop
  "    if ((await send()).ok) return 'sent';",
  "    if (n < tries) await sleep(1500 * n);",
  "  }",
  "  return 'lost';",
  "}",
  "export async function checkedAfterCleanup(stop: () => void) {",
  "  for (let i = 0; i < 100 && !told(); i++) await sleep(20);",                             // 50: checked after a cleanup
  "  stop();",
  "  if (!told()) throw new Error('never told');",
  "}",
  "export async function paced(pages: number) {",
  "  for (let i = 0; i < pages; i++) {",                                                     // 55: paced work, not a wait
  "    await send();",
  "    await sleep(100);",
  "  }",
  "}",
  "export async function batches(rows: string[]) {",
  "  for (let i = 0; i < rows.length; i += 50) {",                                          // 61: goes through a list, with a pause between its parts
  "    const ok = await Promise.all(rows.slice(i, i + 50).map(async () => { const r = await send(); return r.ok; }));",
  "    if (i + 50 < rows.length && ok.length > 0) await sleep(1000);",
  "  }",
  "}",
  "const PAUSES = [100, 400, 900];",
  "export async function tried() {",
  "  for (let i = 0; i < PAUSES.length; i++) {",                                             // 68: silent (a list of pauses is a count of tries)
  "    if ((await send()).ok) return;",
  "    await sleep(PAUSES[i]!);",
  "  }",
  "}",
  "export async function warned(most: number) {",
  "  for (let attempt = 1; attempt <= most; attempt++) {",                                   // 74: a warning says so
  "    if ((await send()).ok) return;",
  "    await sleep(50);",
  "  }",
  "  console.warn(`given up after ${most} attempts`);",
  "}",
];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'silent-wait-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await mkdir(join(dir, 'test'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'waits' }));
  await writeFile(join(dir, 'src/waits.ts'), SOURCE.join('\n'));
  await writeFile(join(dir, 'test/waits.test.ts'), SOURCE.join('\n'));
  const facts = await extractFacts(dir, {});
  for (const e of facts.errorHandling.filter((f) => f.kind === 'silent_wait')) {
    silent.set(e.loc.file, [...(silent.get(e.loc.file) ?? []), e.loc.line].sort((a, b) => a - b));
  }
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('a wait or retry that gives up without saying so', () => {
  it('is found where running out goes on as if what was waited for had happened', () => {
    expect(silent.get('src/waits.ts')).toEqual([8, 11, 68]);
  });

  it('is not one that says so: after the loop, on the last try, by what it returns, or after a cleanup; nor paced work', () => {
    for (const line of [19, 26, 30, 35, 43, 50, 55, 61, 74]) expect(silent.get('src/waits.ts')).not.toContain(line);
  });

  it('is read in tests as in product code', () => {
    expect(silent.get('test/waits.test.ts')).toEqual([8, 11, 68]);
  });
});
