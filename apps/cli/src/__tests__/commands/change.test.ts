/**
 * `recurrsive change` through the real program, on a real git repository:
 * exit code 0 when the change passes, 2 when it does not, 1 when it cannot be
 * judged; the same report as text, JSON and Markdown; the base analyzed once.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli as run } from '../helpers/run-cli.js';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-cli-change-'));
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

describe('recurrsive change', () => {
  it('passes a change that fixes and introduces nothing, and keeps the base\'s analysis', async () => {
    await rm(join(dir, 'app.py'));
    const text = await run(dir, 'change', dir, '--base', 'HEAD');
    expect(text.exitCode, text.output).toBe(0);
    expect(text.output).toMatch(/Fixed \(\d+\)/);
    expect(text.output).toContain('security.shell-command-from-input');
    expect(text.output).toMatch(/This change introduces no finding and fixes \d+ findings\. It passes\./);
    // The base was analyzed once and kept by commit and rules
    expect(await readdir(join(dir, '.recurrsive', 'commits'))).toHaveLength(1);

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
});
