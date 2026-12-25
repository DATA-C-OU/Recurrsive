import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let work: string;
let repo: string;
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' }).trim();

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'recurrsive-at-commit-'));
  repo = join(work, 'repo');
  mkdirSync(join(repo, 'app'), { recursive: true });
  git('init', '--quiet');
  writeFileSync(join(repo, 'app/a.ts'), 'export const a = 1;\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'first');
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

describe('a commit as files', () => {
  it.each(['SIGINT', 'SIGKILL'] as const)('leaves nothing in the temporary directory nor in the repository when the process is ended by %s in the middle, busy as it is', async (signal) => {
    const temporary = join(work, `tmp-${signal}`);
    mkdirSync(temporary);
    // Reads the commit's directory of the project, then holds the thread for good, as a long analysis does for a while
    const script = `
      const { atCommit } = await import(${JSON.stringify(new URL('../../dist/at-commit.js', import.meta.url).href)});
      const { existsSync, writeSync } = await import('node:fs');
      await atCommit(${JSON.stringify(join(repo, 'app'))}, 'HEAD', async (dir) => { writeSync(1, existsSync(dir + '/a.ts') ? 'there' : 'not there'); for (;;); });`;
    const run = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary }, stdio: ['ignore', 'pipe', 'inherit'] });
    const [said] = await once(run.stdout, 'data') as [Buffer];
    expect(said.toString()).toBe('there');
    expect(readdirSync(temporary)).toHaveLength(1);
    expect(git('worktree', 'list').split('\n')).toHaveLength(2);

    run.kill(signal);
    await once(run, 'exit');
    await vi.waitFor(() => {
      expect(readdirSync(temporary)).toEqual([]);
      expect(git('worktree', 'list').split('\n')).toHaveLength(1);
      expect(existsSync(join(repo, '.git/worktrees/tree'))).toBe(false);
    }, { timeout: 10_000, interval: 50 });
  });
});
