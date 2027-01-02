/**
 * One time limit for a test and for a hook, in every package. The tests do
 * real work (analyses of repositories on disk, servers, clones, pages in a
 * DOM) and run beside the whole build on a busy runner, where vitest's 5
 * seconds is reached without anything being wrong. A package was found to
 * need a longer limit by a red run three times; this holds all of them to
 * one, so the next package is not found the same way.
 *
 * The limit is there to end a test that hangs, and measures nothing. At 30 s
 * it was one and a half times what four analyses in a row take on a runner,
 * and a runner that was one and a half times as slow as the day before
 * reached it (2027-01-02). A test may have a longer one of its own, and no
 * shorter one.
 *
 * And the suites run a few at a time, said once where every way of running
 * them reads it. A test that takes 5 s alone passed its 30 s twice in one day
 * beside the whole gate: the script `pnpm test` ran half the cores' worth of
 * suites, and the gate as it is documented (`turbo run build typecheck lint
 * test`) ran up to ten.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const LIMIT = '180_000';

const configs = ['apps', 'packages'].flatMap((top) => readdirSync(join(ROOT, top))
  .filter((dir) => existsSync(join(ROOT, top, dir, 'package.json')))
  .flatMap((dir) => readdirSync(join(ROOT, top, dir)).filter((file) => /^vitest\.config\.[cm]?[jt]s$/.test(file)).map((file) => join(top, dir, file))));

describe('how long a test may take', () => {
  it('is said by every package that has tests', () => {
    // every package with a test script has a configuration to say it in
    const tested = ['apps', 'packages'].flatMap((top) => readdirSync(join(ROOT, top)).map((dir) => join(top, dir)))
      .filter((dir) => existsSync(join(ROOT, dir, 'package.json')) && /vitest/.test(String((JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts?.['test'] ?? '')));
    expect(tested.length).toBeGreaterThan(5);
    expect(tested.filter((dir) => !configs.some((config) => config.startsWith(`${dir}/`)))).toEqual([]);
  });

  it('the suites run a few at a time, however they are started', () => {
    const turbo = JSON.parse(readFileSync(join(ROOT, 'turbo.json'), 'utf8')) as { concurrency?: string };
    expect(turbo.concurrency).toBe('50%');
    // No script says another number: the one above is every run's
    expect(readFileSync(join(ROOT, 'package.json'), 'utf8')).not.toMatch(/--concurrency/);
  });

  it.each(configs)('%s: a test and a hook have the one limit', (config) => {
    const text = readFileSync(join(ROOT, config), 'utf8');
    expect(/\btestTimeout:\s*([\d_]+)/.exec(text)?.[1], 'testTimeout').toBe(LIMIT);
    expect(/\bhookTimeout:\s*([\d_]+)/.exec(text)?.[1], 'hookTimeout').toBe(LIMIT);
  });

  it('no test has a shorter one of its own', () => {
    const milliseconds = (written: string): number => Number(written.replaceAll('_', ''));
    const shorter = configs.map((config) => join(config, '..', 'src')).flatMap((src) => readdirSync(join(ROOT, src), { recursive: true, encoding: 'utf8' })
      .filter((file) => /__tests__\/.*\.test\.tsx?$/.test(file))
      .flatMap((file) => [...readFileSync(join(ROOT, src, file), 'utf8').matchAll(/^ *\}, ([\d_]+)\);$/gm)]
        .map(([, its]) => milliseconds(its!)).filter((its) => its >= 10_000 && its < milliseconds(LIMIT)).map((its) => `${join(src, file)}: ${its}`)));
    expect(shorter).toEqual([]);
  });
});

/**
 * A lint warning is refused like an error, in every package. A warning that
 * passes is read by nobody: an import nothing used landed on main that way
 * (2026-12-24), seen only when one package was linted by hand.
 */
describe('what the lint lets pass', () => {
  const linted = ['apps', 'packages'].flatMap((top) => readdirSync(join(ROOT, top)).map((dir) => join(top, dir)))
    .filter((dir) => existsSync(join(ROOT, dir, 'package.json')))
    // One that is its manifest alone (what is installed together) has nothing to lint
    .filter((dir) => readdirSync(join(ROOT, dir)).some((name) => name !== 'package.json' && name !== 'node_modules' && !name.startsWith('.')))
    .map((dir) => [dir, String((JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts?.['lint'] ?? '')] as const);

  it('is nothing: every package lints, and none lets a warning through', () => {
    expect(linted.length).toBeGreaterThan(10);
    expect(linted.filter(([, script]) => !/^eslint --max-warnings 0\b/.test(script)).map(([dir]) => dir)).toEqual([]);
  });
});
