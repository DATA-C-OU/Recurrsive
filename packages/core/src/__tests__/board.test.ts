/**
 * scripts/board.mjs on a repository of its own: a bare remote, the clones
 * that push to it, and every case the board tells apart (work merged, landed
 * as the same patches, landed by a squash, in flight, a stack, two branches on
 * the same files, a claim on main gone stale, a commit outside a merge, a
 * branch that shares no history with main).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const BOARD = resolve(__dirname, '../../../../scripts/board.mjs');
const NOW = '2026-12-20T00:00:00Z';
let dir = '';
/** No configuration of the machine running the tests reaches these repositories. */
const env = () => ({ ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'gitconfig') });

function git(cwd: string, args: string[], date = '2026-12-01T12:00:00Z'): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...env(), GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
}
function write(cwd: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
}
function commit(cwd: string, message: string, files: Record<string, string>, date?: string): void {
  write(cwd, files);
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', message], date);
}
function board(cwd: string, ...args: string[]): string {
  return execFileSync(process.execPath, [BOARD, '--now', NOW, '--days', '30', ...args], { cwd, encoding: 'utf8', env: env() });
}

const ROADMAP = [
  '# Roadmap',
  '- Old work: in progress on `claude/merged-work`.',
  '- A rename: in progress on `claude/gone`.',
  '- The file `engine/thing.ts` is in progress.',
  '- Sharing: PR #7 remains open.',
  '',
].join('\n');

interface Board {
  fetched: boolean;
  main: { branch: string };
  inFlight: Array<{ branch: string; claim: string | null; namesOthers: string[]; activity: string; days: number; onlyRoadmap: boolean; conflicts: string[] | null; bot: boolean; ahead: number }>;
  sameWork: Array<{ branch: string; alsoOn: string[]; how: string }>;
  overlaps: Array<{ branches: string[]; files: string[] }>;
  staleClaims: Array<{ line: number; name: string; why: string }>;
  outsideMerge: Array<{ subject: string; how: string }>;
  landed: Array<{ branch: string; how: string }>;
  apart: Array<{ branch: string; date: string; why: string }>;
  attention: string[];
}
let other = '';
let result: Board;

// Each test runs the script over real git repositories in a child process: on a loaded runner that takes seconds, not milliseconds
describe('node scripts/board.mjs', { timeout: 60_000 }, () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'recurrsive-board-'));
    writeFileSync(join(dir, 'gitconfig'), '[user]\n\tname = Tester\n\temail = tester@example.com\n[commit]\n\tgpgsign = false\n');
    const remote = join(dir, 'remote.git');
    const work = join(dir, 'work');
    git(dir, ['init', '-q', '--bare', '-b', 'main', remote]);
    git(dir, ['init', '-q', '-b', 'main', work]);
    git(work, ['remote', 'add', 'origin', remote]);
    commit(work, 'start', { 'docs/ROADMAP.md': ROADMAP, 'a.ts': 'one\ntwo\nthree\n', 'b.ts': 'b\n', 'package.json': '{}\n' }, '2026-10-01T12:00:00Z');
    git(work, ['push', '-q', 'origin', 'main']);
    // A clone that has seen main alone: the board it reads must fetch the branches pushed after it
    other = join(dir, 'other');
    git(dir, ['clone', '-q', remote, other]);

    const branch = (name: string, from = 'main') => git(work, ['checkout', '-q', '-b', name, from]);
    const push = (name: string) => git(work, ['push', '-q', 'origin', name]);

    // Merged with a merge commit
    branch('claude/merged-work');
    commit(work, 'merged work', { 'c.ts': 'c\n' }, '2026-12-02T12:00:00Z');
    push('claude/merged-work');
    // Two commits a squash will carry as one
    branch('claude/squashed', 'main');
    commit(work, 'first half', { 'a.ts': 'ONE\ntwo\nthree\n' }, '2026-12-03T12:00:00Z');
    commit(work, 'second half', { 'a.ts': 'ONE\ntwo\nTHREE\n' }, '2026-12-03T13:00:00Z');
    push('claude/squashed');
    // A change the same file's later history on main will conflict with
    branch('claude/elsewhere', 'main');
    commit(work, 'elsewhere', { 'a.ts': 'uno\ntwo\nthree\n', 'b.ts': 'b elsewhere\n' }, '2026-12-19T12:00:00Z');
    push('claude/elsewhere');
    // Cherry-picked onto main as the same patch
    branch('claude/cherry', 'main');
    commit(work, 'cherry', { 'f.ts': 'f\n' }, '2026-12-04T12:00:00Z');
    push('claude/cherry');
    const cherry = git(work, ['rev-parse', 'HEAD']).trim();
    // Untouched for weeks, and never claimed
    branch('claude/old', 'main');
    commit(work, 'old', { 'e.ts': 'e\n' }, '2026-11-01T12:00:00Z');
    push('claude/old');
    // A claim and nothing else
    branch('claude/claim-only', 'main');
    commit(work, 'claim', { 'docs/ROADMAP.md': `${ROADMAP}- Gadgets: in progress on \`claude/claim-only\`.\n` }, '2026-12-10T12:00:00Z');
    push('claude/claim-only');
    // A dependency update a bot opened
    branch('dependabot/npm_and_yarn/x', 'main');
    commit(work, 'bump', { 'package.json': '{"x":1}\n' }, '2026-12-15T12:00:00Z');
    push('dependabot/npm_and_yarn/x');

    // main moves: the merge, the squash, the cherry-pick, a direct commit
    git(work, ['checkout', '-q', 'main']);
    git(work, ['merge', '-q', '--no-ff', '-m', 'Merge pull request #5 from org/claude/merged-work', 'claude/merged-work'], '2026-12-05T12:00:00Z');
    git(work, ['merge', '-q', '--squash', 'claude/squashed'], '2026-12-06T12:00:00Z');
    git(work, ['commit', '-q', '-m', 'Share things (#7)'], '2026-12-06T12:00:00Z');
    git(work, ['cherry-pick', cherry], '2026-12-07T12:00:00Z');
    commit(work, 'direct fix', { 'a.ts': 'ONE\nTWO\nTHREE\n' }, '2026-12-08T12:00:00Z');
    git(work, ['push', '-q', 'origin', 'main']);

    // In flight, and a stack on top of it
    branch('feat/in-flight', 'main');
    commit(work, 'claim widgets', { 'docs/ROADMAP.md': `${ROADMAP}- Widgets: in progress on \`feat/in-flight\`.\n`, 'b.ts': 'b widgets\n' }, '2026-12-18T12:00:00Z');
    push('feat/in-flight');
    branch('fix/on-top', 'feat/in-flight');
    commit(work, 'on top', { 'd.ts': 'd\n' }, '2026-12-19T13:00:00Z');
    push('fix/on-top');

    // A project of its own, kept on the remote to try the product on
    git(work, ['checkout', '-q', '--orphan', 'verify/other-project']);
    git(work, ['rm', '-rq', '--cached', '.']);
    commit(work, 'another project', { 'own.ts': 'own\n' }, '2026-12-17T12:00:00Z');
    push('verify/other-project');

    result = JSON.parse(board(other, '--json')) as Board;
  }, 60_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('fetches first, and reads main from the remote', () => {
    expect(result.fetched).toBe(true);
    expect(result.main.branch).toBe('main');
    expect(result.inFlight.length).toBeGreaterThan(0);
  });

  it('tells work that landed from work in flight, however it landed', () => {
    expect(result.landed).toEqual([
      { branch: 'claude/cherry', how: 'same patches' },
      { branch: 'claude/merged-work', how: 'merged' },
      { branch: 'claude/squashed', how: 'same contents' },
    ]);
    expect(result.inFlight.map((b) => b.branch)).toEqual([
      'fix/on-top',
      'claude/elsewhere',
      'feat/in-flight',
      'dependabot/npm_and_yarn/x',
      'claude/claim-only',
      'claude/old',
    ]);
  });

  it("reads each branch's claim, its activity and whether it merges", () => {
    const of = (name: string) => result.inFlight.find((b) => b.branch === name);
    expect(of('feat/in-flight')?.claim).toBe('- Widgets: in progress on `feat/in-flight`.');
    expect(of('fix/on-top')).toMatchObject({ claim: null, namesOthers: ['feat/in-flight'], activity: 'active', ahead: 2 });
    expect(of('claude/elsewhere')?.conflicts).toEqual(['a.ts']);
    expect(of('feat/in-flight')?.conflicts).toEqual([]);
    expect(of('claude/old')).toMatchObject({ activity: 'stale', days: 48, claim: null });
    expect(of('claude/claim-only')).toMatchObject({ activity: 'quiet', onlyRoadmap: true });
    expect(of('dependabot/npm_and_yarn/x')).toMatchObject({ bot: true, claim: null });
  });

  it('says which work is on two branches, and which branches will meet', () => {
    expect(result.sameWork).toEqual([{ branch: 'feat/in-flight', alsoOn: ['fix/on-top'], how: 'every commit' }]);
    // The stack's base is part of its top, and the stale branch meets no one
    expect(result.overlaps).toEqual([{ branches: ['fix/on-top', 'claude/elsewhere'], files: ['b.ts'] }]);
  });

  it("finds main's claims that are no longer true, and nothing else", () => {
    expect(result.staleClaims.map(({ line, name, why }) => ({ line, name, why }))).toEqual([
      { line: 2, name: 'claude/merged-work', why: 'it has landed in main' },
      { line: 3, name: 'claude/gone', why: 'no such branch on the remote' },
      { line: 5, name: '#7', why: 'main holds its merge' },
    ]);
  });

  it('lists what reached main without a merge commit', () => {
    expect(result.outsideMerge.map((c) => `${c.how}: ${c.subject}`)).toEqual(['pushed directly: direct fix', 'pushed directly: cherry', 'squash of #7: Share things (#7)']);
  });

  it('says once per branch what needs someone', () => {
    expect(result.attention).toEqual([
      'docs/ROADMAP.md:2 on main names claude/merged-work as under way, but it has landed in main',
      'docs/ROADMAP.md:3 on main names claude/gone as under way, but no such branch on the remote',
      'docs/ROADMAP.md:5 on main names #7 as under way, but main holds its merge',
      'feat/in-flight: its commits are all on fix/on-top',
      'fix/on-top: no line of its roadmap names it (it names feat/in-flight)',
      'claude/elsewhere: no line of its roadmap names it',
      'claude/claim-only: it changes nothing but the roadmap',
      'claude/old: no line of its roadmap names it; no commit for 48 days',
      expect.stringMatching(/^[0-9a-f]{7} reached main without a merge commit \(pushed directly\)$/),
      expect.stringMatching(/^[0-9a-f]{7} reached main without a merge commit \(pushed directly\)$/),
      expect.stringMatching(/^[0-9a-f]{7} reached main without a merge commit \(squash of #7\)$/),
    ]);
  });

  it('sets apart a branch that shares no history with main: nothing to merge, and nobody needed', () => {
    expect(result.apart).toEqual([{ branch: 'verify/other-project', date: expect.stringMatching(/^2026-12-17/), why: 'it shares no history with main' }]);
    expect(result.attention.join('\n')).not.toContain('verify/other-project');
  });

  it('in a shallow clone, reads the rest of the history, and without fetching says what it cannot tell', () => {
    const shallow = join(dir, 'shallow');
    git(dir, ['clone', '-q', '--depth', '1', '--no-single-branch', `file://${join(dir, 'remote.git')}`, shallow]);
    const part = JSON.parse(board(shallow, '--no-fetch', '--json')) as Board;
    expect(part.apart.map((b) => b.branch)).toContain('feat/in-flight');
    expect(new Set(part.apart.map((b) => b.why))).toEqual(new Set(['this clone is shallow and holds no commit it shares with main (without --no-fetch, the board fetches the rest)']));
    // The oldest commit it holds has no parents here, whatever it is: nothing is said of how it reached main
    expect(part.outsideMerge).toEqual([]);
    expect(JSON.parse(board(shallow, '--json'))).toEqual(JSON.parse(board(other, '--json')));
  });

  it('prints the same board for a person, and the landed branches alone', () => {
    const text = board(other, '--no-fetch');
    expect(text).toContain('Apart from main\n  verify/other-project  2026-12-17: it shares no history with main');
    expect(text).toContain('In flight (6)');
    expect(text).toMatch(/claude\/elsewhere {2}2026-12-19 active, 1 ahead, 5 behind, 2 files, conflicts with main in a\.ts/);
    expect(text).toContain('feat/in-flight: its commits are all on fix/on-top');
    expect(text).toContain('Landed, still on the remote: 3');
    expect(text).toContain('Needs someone: 11');
    expect(board(other, '--no-fetch', '--landed').trim().split('\n')).toEqual(['claude/cherry', 'claude/merged-work', 'claude/squashed']);
  });
});
