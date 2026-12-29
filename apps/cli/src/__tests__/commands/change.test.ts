/**
 * `change` through the real program, on a real git repository:
 * exit code 0 when the change passes, 2 when it does not, 1 when it cannot be
 * judged; the same report as text, JSON and Markdown; the base analyzed once.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'cli-change-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
  const git = (...args: string[]): void => void execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, env });
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('change', () => {
  it('passes a change that fixes and introduces nothing, and keeps the base\'s analysis', async () => {
    await rm(join(dir, 'app.py'));
    const text = await run(dir, 'change', dir, '--base', 'HEAD');
    expect(text.exitCode, text.output).toBe(0);
    expect(text.output).toMatch(/Fixed \(\d+\)/);
    expect(text.output).toContain('security.shell-command-from-input');
    expect(text.output).toMatch(/This change introduces no finding and fixes \d+ findings\. It passes\./);
    // The base was analyzed once and kept by commit and rules
    // Kept for the next time, and out of git's sight: it is no part of what the change does
    expect((await readdir(join(dir, PRODUCT.folder, 'commits'))).sort()).toEqual(['.gitignore', expect.stringMatching(/^[0-9a-f]{32}\.json$/)]);

    const json = await run(dir, 'change', dir, '--base', 'HEAD', '--json');
    expect(JSON.parse(json.output)).toMatchObject({ verdict: 'pass', introduced: [], base: { ref: 'HEAD' } });
    const markdown = await run(dir, 'change', dir, '--base', 'HEAD', '--markdown');
    expect(markdown.output).toMatch(/^## What this change does\n\n✅ This change introduces no finding/);
    expect(markdown.output).toContain('### Fixed (');
  }, 120_000);

  it('fails with exit code 2 on a change that introduces what the gate fails on, and passes it under a looser threshold', async () => {
    await cp(join(dir, 'src/server.ts'), join(dir, 'src/server-copy.ts'));
    const failing = await run(dir, 'change', dir, '--base', 'HEAD');
    expect(failing.exitCode).toBe(2);
    expect(failing.output).toContain('fails the gate · high · ');
    expect(failing.output).toMatch(/It does not pass: It introduces \d+ findings the gate fails on\./);
    expect((await run(dir, 'change', dir, '--base', 'HEAD', '--fail-on', 'critical')).exitCode).toBe(0);
  }, 120_000);

  it('says why it cannot judge, with exit code 1: a base the repository does not have, a path that is no directory', async () => {
    const missing = await run(dir, 'change', dir, '--base', 'no-such-branch');
    expect(missing.exitCode).toBe(1);
    expect(missing.output).toContain('No commit "no-such-branch" in this repository.');
    expect((await run(dir, 'change', join(dir, 'nowhere'))).output).toContain('Path does not exist');
    expect((await run(dir, 'change', dir, '--fail-on', 'urgent')).exitCode).toBe(1);
  }, 60_000);

  it('says in words that a change needs a repository with a commit, never as git\'s own error', async () => {
    // A directory in no repository
    const plain = join(root, 'plain');
    await mkdir(plain);
    await writeFile(join(plain, 'app.py'), 'print("hello")\n');
    const outside = await run(plain, 'change', plain);
    expect(outside.exitCode).toBe(1);
    expect(outside.output).toContain('is not in a git repository. A change is what the working tree does against a commit, and there is none here to compare it with.');
    // A repository nothing was committed to yet
    const unborn = join(root, 'unborn');
    await mkdir(unborn);
    await writeFile(join(unborn, 'app.py'), 'print("hello")\n');
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: unborn });
    const empty = await run(unborn, 'change', unborn);
    expect(empty.exitCode).toBe(1);
    expect(empty.output).toContain('This repository has no commit yet.');
    for (const said of [outside.output, empty.output]) {
      expect(said).not.toMatch(/fatal:|Command failed|rev-parse/);
      expect(said).not.toContain('It passes');
    }
  }, 60_000);
});
