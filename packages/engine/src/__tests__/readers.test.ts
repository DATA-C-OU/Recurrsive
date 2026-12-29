/**
 * Readers beside an analysis give what the analysis reads itself: the same
 * facts, in the same order, however many there are; and what one does not
 * give, for whatever reason, the analysis reads. The built readers in real
 * threads, on a project written for it; nothing is replaced.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { extractFacts, FileFactCache } from '../index.js';
import { Readers, readersHere } from '../readers.js';

const SAMPLE = resolve(__dirname, 'fixtures/sample-app');
const nested = (deep: number): string => `export const x = ${'['.repeat(deep)}1${']'.repeat(deep)};\n`;
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-readers-'));
  await cp(SAMPLE, root, { recursive: true });
  await mkdir(join(root, 'svc'), { recursive: true });
  await mkdir(join(root, 'vendor/lib'), { recursive: true });
  for (let i = 0; i < 70; i++) {
    await writeFile(join(root, `svc/module_${i}.py`), `import requests\nfrom svc.module_${(i + 1) % 70} import step_${(i + 1) % 70}\n\ndef step_${i}(value):\n    requests.get(f"https://example.test/{value}")\n    return step_${(i + 1) % 70}(value)\n`);
    await writeFile(join(root, `svc/part-${i}.ts`), `import { part${(i + 1) % 70} } from './part-${(i + 1) % 70}.js';\nexport const part${i} = (n: number): number => (n > ${i} ? part${(i + 1) % 70}(n - 1) : n);\n`);
  }
  await writeFile(join(root, 'svc/main.go'), 'package main\n\nimport "net/http"\n\nfunc main() { http.HandleFunc("/ping", func(w http.ResponseWriter, r *http.Request) {}) }\n');
  await writeFile(join(root, 'svc/Card.vue'), '<script setup lang="ts">\nimport { part1 } from "./part-1.js";\nconst n = part1(2);\n</script>\n<template><b>{{ n }}</b></template>\n');
  await writeFile(join(root, 'svc/deep.ts'), nested(50_000)); // deeper than it can be read
  await writeFile(join(root, 'vendor/lib/it.py'), 'import os\n');
});
afterAll(() => rm(root, { recursive: true, force: true }));

/** What was extracted, without how long it took. */
async function facts(readers: number, cache?: FileFactCache): Promise<unknown> {
  const { stats, ...rest } = await extractFacts(root, { gitHistory: false, readers, ...(cache ? { cache } : {}) });
  return { ...rest, stats: { ...stats, durationMs: 0 } };
}

describe('reading with several readers', () => {
  it('gives the same facts, in the same order, as reading alone, and names the same file as not read', async () => {
    const alone = await facts(0);
    expect(await facts(2)).toEqual(alone);
    expect(await facts(4)).toEqual(alone);
    const { stats } = alone as { stats: { parseErrors: Array<{ file: string }> } };
    expect(stats.parseErrors.map((e) => e.file)).toEqual(['svc/deep.ts']);
  }, 60_000);

  it('keeps the same facts for the next analysis, which then reads nothing', async () => {
    const file = join(root, '..', `${root.split('/').pop()}.facts`);
    try {
      const first = await FileFactCache.open(file);
      const read = await facts(3, first);
      first.save();
      const next = await FileFactCache.open(file);
      expect(await facts(3, next)).toEqual(read);
      next.close();
      // The one that cannot be read has no facts to keep, and is tried each time
      expect([next.extracted, next.reused]).toEqual([0, first.extracted]);
    } finally {
      await rm(file, { force: true });
    }
  }, 60_000);

  it('gives nothing for a file it cannot read, and for every file once its readers are gone', async () => {
    const readers = Readers.forReading(0, 2)!;
    const asked = (path: string, content: string) => ({ path, content, language: 'typescript' as const, bytes: content.length, followed: true });
    const [good, bad] = await readers.read([asked('a.ts', 'export const a = 1;'), asked('b.ts', nested(50_000))]);
    expect(JSON.parse(new TextDecoder().decode(good!))).toMatchObject({ frameworks: [], exports: [expect.objectContaining({ name: 'a' })] });
    expect(bad).toBeNull();
    const under = readers.read([asked('c.ts', 'export const c = 1;')]);
    await readers.close();
    expect((await under).length).toBe(1); // answered, with facts or without: nothing waits for a reader that ended
    expect(await readers.read([asked('d.ts', 'export const d = 1;')])).toEqual([null]);
  }, 30_000);
});

describe('how many readers', () => {
  it('none for a little to read or a machine good for one, and never more than four', () => {
    expect(Readers.forReading(1_000)).toBeUndefined();
    expect(Readers.forReading(1e9, 1)).toBeUndefined();
    expect(readersHere()).toBeLessThanOrEqual(4);
  });
});
