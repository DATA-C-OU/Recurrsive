/** A file written whole or not at all, however many write it at once. */

import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { putInPlace } from '../put-in-place.js';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'put-')); });
afterEach(() => rm(dir, { recursive: true, force: true }));

it('two writes of one file at once both end, one of them whole in its place and nothing beside it', async () => {
  const path = join(dir, 'kept.json');
  const texts = Array.from({ length: 20 }, (_, n) => String(n).repeat(100_000));
  await Promise.all(texts.map((text) => putInPlace(path, text, 0o600)));
  expect(texts).toContain(await readFile(path, 'utf-8'));
  expect(await readdir(dir)).toEqual(['kept.json']);
  if (process.platform !== 'win32') expect((await stat(path)).mode & 0o777).toBe(0o600);
});

it('a write that cannot be put in its place leaves nothing behind', async () => {
  await mkdir(join(dir, 'a-folder'));
  await expect(putInPlace(join(dir, 'a-folder'), 'over a folder')).rejects.toThrow();
  expect(await readdir(dir)).toEqual(['a-folder']);
});
