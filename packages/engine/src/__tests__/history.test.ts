/**
 * What git history says about a repository, read from a real repository
 * made here with fixed commit times: how often each file changed and by how
 * many people, renames followed, files that change together, a mass edit
 * left out of coupling, the window anchored to HEAD (so the same commit
 * gives the same history), and new files not yet committed.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HistoryFact } from '@recurrsive/core';
import { readHistory } from '../history.js';

let repo = '';
let history: HistoryFact | undefined;
const DAY = 86_400;
const HEAD_TIME = 1_750_000_000; // 2025-06-15

function commit(files: Record<string, string>, author: string, at: number, message: string, remove: string[] = []): void {
  for (const [path, text] of Object.entries(files)) {
    execFileSync('mkdir', ['-p', join(repo, path, '..')]);
    execFileSync('sh', ['-c', `printf '%s' "$1" > "$2"`, 'sh', text, join(repo, path)]);
  }
  for (const path of remove) execFileSync('git', ['-C', repo, 'rm', '-q', path]);
  execFileSync('git', ['-C', repo, 'add', '-A']);
  const date = `@${at} +0000`;
  execFileSync('git', ['-C', repo, 'commit', '-q', '-m', message, '--author', `${author} <${author}@example.com>`], {
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_COMMITTER_NAME: 'ci', GIT_COMMITTER_EMAIL: 'ci@example.com' },
  });
}

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'recurrsive-history-'));
  await mkdir(join(repo, 'src'), { recursive: true });
  execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main']);
  // Outside the window (more than a year before HEAD): not counted
  commit({ 'src/old.ts': 'old', 'src/limits.ts': 'l0', 'types/models.ts': 'm0' }, 'ana', HEAD_TIME - 400 * DAY, 'start');
  // Six changes that touch the limits and the models together; ana four times, ben twice
  for (let i = 1; i <= 6; i++) {
    commit({ 'src/limits.ts': `l${i}`, 'types/models.ts': `m${i}` }, i <= 4 ? 'ana' : 'ben', HEAD_TIME - (100 - i) * DAY, `model ${i}`);
  }
  // The models alone, twice more
  commit({ 'types/models.ts': 'm7' }, 'ben', HEAD_TIME - 50 * DAY, 'model 7');
  commit({ 'types/models.ts': 'm8' }, 'ben', HEAD_TIME - 49 * DAY, 'model 8');
  // A rename: the history of src/engine.ts carries to src/core.ts
  commit({ 'src/engine.ts': 'e1\n'.repeat(20) }, 'ana', HEAD_TIME - 40 * DAY, 'engine');
  execFileSync('git', ['-C', repo, 'mv', 'src/engine.ts', 'src/core.ts']);
  commit({}, 'ana', HEAD_TIME - 30 * DAY, 'rename');
  commit({ 'src/core.ts': `${'e1\n'.repeat(20)}e2\n` }, 'ben', HEAD_TIME - 20 * DAY, 'core');
  // A mass edit of 31 files: counted as a change of each, never as coupling
  const mass: Record<string, string> = { 'src/limits.ts': 'fmt', 'types/models.ts': 'fmt' };
  for (let i = 0; i < 29; i++) mass[`gen/f${i}.ts`] = `f${i}`;
  commit(mass, 'cy', HEAD_TIME - 10 * DAY, 'format everything');
  // A new migration added a week before HEAD
  commit({ 'db/migrations/0002_drop.sql': 'drop table old;' }, 'ana', HEAD_TIME, 'drop old');
  // Not committed yet
  await writeFile(join(repo, 'src/new.ts'), 'new');
  const present = new Set(execFileSync('git', ['-C', repo, 'ls-files', '--cached', '--others', '--exclude-standard']).toString().split('\n').filter(Boolean));
  history = await readHistory(repo, present);
}, 60_000);

afterAll(() => rm(repo, { recursive: true, force: true }));

describe('history', () => {
  it('reads the window that ends at HEAD, whatever today is', () => {
    expect(history!.window).toEqual({
      since: new Date((HEAD_TIME - 365 * DAY) * 1000).toISOString(),
      until: new Date(HEAD_TIME * 1000).toISOString(),
      first: new Date((HEAD_TIME - 365 * DAY) * 1000).toISOString(),
      commits: 13,
      truncated: false,
    });
    expect(history!.authors).toBe(3);
  });

  it('counts each file\'s commits and authors in the window, and who did most', () => {
    expect(history!.files['src/limits.ts']).toMatchObject({ commits: 7, authors: 3, mainAuthorShare: 0.57 });
    expect(history!.files['types/models.ts']).toMatchObject({ commits: 9, authors: 3 });
    expect(history!.files['src/old.ts']).toBeUndefined(); // last changed before the window
  });

  it('follows a rename back to the file\'s older name', () => {
    expect(history!.files['src/core.ts']).toMatchObject({ commits: 3, authors: 2, added: new Date((HEAD_TIME - 40 * DAY) * 1000).toISOString() });
  });

  it('finds files that change together, leaving out a mass edit', () => {
    expect(history!.coupling).toEqual([{ a: 'src/limits.ts', b: 'types/models.ts', together: 6, degree: 0.75 }]);
  });

  it('says when a file was added, and which files no commit holds yet', () => {
    expect(history!.files['db/migrations/0002_drop.sql']?.added).toBe(new Date(HEAD_TIME * 1000).toISOString());
    expect(history!.uncommitted).toEqual(['src/new.ts']);
  });

  it('says a shallow clone cuts the window short', async () => {
    const shallow = await mkdtemp(join(tmpdir(), 'recurrsive-shallow-'));
    try {
      execFileSync('git', ['clone', '-q', '--depth', '3', `file://${repo}`, shallow]);
      const present = new Set(execFileSync('git', ['-C', shallow, 'ls-files']).toString().split('\n').filter(Boolean));
      const cut = await readHistory(shallow, present);
      expect(cut!.window.truncated).toBe(true);
      expect(cut!.window.commits).toBe(2); // the boundary commit lists every file as added: left out
      expect(cut!.window.first).toBe(new Date((HEAD_TIME - 10 * DAY) * 1000).toISOString()); // the oldest commit read
    } finally {
      await rm(shallow, { recursive: true, force: true });
    }
  });

  it('reads a subdirectory\'s own history, with paths as its analysis names them', async () => {
    const sub = await readHistory(join(repo, 'src'), new Set(['limits.ts', 'core.ts', 'old.ts', 'new.ts']));
    expect(sub!.window.commits).toBe(10); // the commits that touched src/: six model changes, engine, rename, core, the mass edit
    expect(sub!.files['limits.ts']).toMatchObject({ commits: 7 });
    expect(sub!.files['core.ts']).toMatchObject({ commits: 3 });
    expect(Object.keys(sub!.files).sort()).toEqual(['core.ts', 'limits.ts']);
    expect(sub!.uncommitted).toEqual(['new.ts']);
  });

  it('has nothing to say outside a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'recurrsive-plain-'));
    try {
      expect(await readHistory(plain, new Set())).toBeUndefined();
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });
});
