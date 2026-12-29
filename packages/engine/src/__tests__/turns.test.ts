/**
 * Reading a project's code gives the runtime a turn every few files. A
 * parser's syntax tree is native memory, freed when its object is collected
 * and only between turns of the event loop: read in one unbroken loop, a
 * project of 10,494 Python files held more than 7 GB of trees (measured on a
 * real one, which the same loop with a turn every 20 files read within
 * 0.4 GB). What is guarded here is the turn itself, which is exact: how many
 * the runtime had between the first file read and the last.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '../index.js';
import type { FactCache } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

/** Turns of the event loop the runtime had between the first and the last file of an extraction, by how many files it read. */
async function turnsWhileReading(files: Record<string, string>): Promise<{ read: number; turns: number }> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-turns-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
  let turns = 0;
  let counting = true;
  const count = (): void => { turns++; if (counting) setImmediate(count); };
  setImmediate(count);
  // Every file's facts are asked of the cache first: when each was reached, in turns
  const reached: number[] = [];
  const cache: FactCache = { has: () => false, get: () => { reached.push(turns); return undefined; }, set: () => undefined };
  try {
    await extractFacts(root, { gitHistory: false, cache });
  } finally {
    counting = false;
  }
  return { read: reached.length, turns: reached.at(-1)! - reached[0]! };
}

describe('reading code gives the runtime a turn', () => {
  it('between each twenty files of the project\'s own code and the next, in either parser\'s language', async () => {
    const python = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`pkg/module_${i}.py`, `def step_${i}(value):\n    return value + ${i}\n`]));
    expect(await turnsWhileReading(python)).toEqual({ read: 100, turns: 4 });
    const typescript = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/module-${i}.ts`, `export const step${i} = (value: number): number => value + ${i};\n`]));
    expect(await turnsWhileReading(typescript)).toEqual({ read: 60, turns: 2 });
  });

  it('and of the code it builds with and does not maintain', async () => {
    const vendored = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`vendor/lib/module_${i}.py`, `import os\n\ndef step_${i}(value):\n    return value + ${i}\n`]));
    expect(await turnsWhileReading(vendored)).toEqual({ read: 40, turns: 1 });
  });
});
