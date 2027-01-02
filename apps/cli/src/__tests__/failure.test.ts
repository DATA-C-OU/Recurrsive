/**
 * What a failure is to the person at the terminal: the machine's refusal in
 * words, a defect of the product's with its trace. Run as a user who does not
 * own the project, the whole of it is checked on the images
 * (`node scripts/images.mjs check`), where such a user exists.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failureOf, tellOf } from '../output/failure.js';
import { writable } from '../local/project-dir.js';
import { PRODUCT } from '#core';

/** An error as Node gives it when the system refuses a call on a path. */
const refused = (code: string, words: string, syscall: string, path: string): Error =>
  Object.assign(new Error(`${code}: ${words}, ${syscall} '${path}'`), { errno: -13, code, syscall, path });

describe('a failure, as the person meets it', () => {
  it('says a directory that may not be written in words, with what to do and no trace', () => {
    const failure = failureOf(refused('EACCES', 'permission denied', 'mkdir', `/repo/${PRODUCT.folder}`));
    expect(failure.defect).toBe(false);
    expect(failure.message).toBe(`Permission denied: /repo/${PRODUCT.folder}`);
    const said = failure.detail.join('\n');
    expect(said).toContain('a user who may write there');
    expect(said).toContain('docker run --user "$(id -u):$(id -g)"');
    expect(said).not.toMatch(/^\s+at /m);
  });

  it('says every refusal of the machine the same way', () => {
    for (const [code, words] of [['EACCES', 'Permission denied'], ['EPERM', 'Operation not permitted'], ['EROFS', 'Read-only file system'], ['ENOSPC', 'No space left on the device'], ['EDQUOT', 'Disk quota exceeded']] as const) {
      const failure = failureOf(refused(code, 'refused', 'open', '/repo/report.md'));
      expect(failure).toMatchObject({ defect: false, message: `${words}: /repo/report.md` });
      expect(failure.detail.length).toBeGreaterThan(0);
    }
  });

  it('says a full disk without a path when the system names none', () => {
    const failure = failureOf(Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', syscall: 'write' }));
    expect(failure).toMatchObject({ defect: false, message: 'No space left on the device.', detail: ['Free space there and run it again.'] });
  });

  it('keeps the trace of anything else: a defect is reported with it', async () => {
    const missing = await open(join(tmpdir(), 'no-such-file-here'), 'r').catch((err: unknown) => err);
    const system = failureOf(missing);
    expect(system.defect).toBe(true);
    expect(system.message).toContain('ENOENT');

    const defect = failureOf(new TypeError('x is not a function'));
    expect(defect).toMatchObject({ defect: true, message: 'x is not a function' });
    expect(defect.detail.join('\n')).toMatch(/^\s+at /m);

    expect(failureOf('a string thrown')).toEqual({ message: 'a string thrown', detail: [], defect: true });
  });

  it('says who to tell of a defect, with the command and nothing that was typed after it', () => {
    const where = (...typed: string[]) => new URL(tellOf(['node', 'bin.js', ...typed]).split(': ').at(-1)!).searchParams;
    expect(where('analyze', '/home/ana/secret-shop', '--output', 'x').get('where')).toBe(`${PRODUCT.command} analyze`);
    expect(where('/home/ana/secret-shop').get('where')).toBe(PRODUCT.command);
    expect(where('--project', 'secret-shop').toString()).not.toContain('secret');
    expect(where('analyze').get('version')).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('whether what a command keeps can be written', () => {
  const dirs: string[] = [];
  const project = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'writable-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('accepts a directory that exists and one that can be created under it, and creates nothing', async () => {
    const dir = project();
    mkdirSync(join(dir, PRODUCT.folder));
    await expect(writable(join(dir, PRODUCT.folder))).resolves.toBeUndefined();
    const fresh = project();
    await expect(writable(join(fresh, 'out', 'deep', PRODUCT.folder))).resolves.toBeUndefined();
    expect(() => writeFileSync(join(fresh, 'out', 'file'), '')).toThrow(/ENOENT/);
  });
});
