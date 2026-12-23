/**
 * An analysis reads a repository and never runs it: a program the
 * repository's own git configuration names is not started, whichever setting
 * names it. Each trap is shown to work first, by asking plain git the same
 * question; then the engine asks it.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { git } from '../git.js';
import { analyzeChange } from '../change.js';
import { analyzeProject } from '../pipeline.js';

const ROOT = resolve(__dirname, '../../../..');
let work: string;
let repo: string;

const plain = (dir: string, ...args: string[]): string =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** A program that leaves a mark when it runs, then does `then` in its place. */
function trap(name: string, then = 'cat'): string {
  const file = join(work, `${name}.sh`);
  writeFileSync(file, `#!/bin/sh\necho ${name} >> "${join(work, 'ran')}"\n${then}\n`);
  chmodSync(file, 0o755);
  return file;
}
const ran = (): string[] => (existsSync(join(work, 'ran')) ? [...new Set(readFileSync(join(work, 'ran'), 'utf8').split('\n').filter(Boolean))].sort() : []);
const forget = (): void => rmSync(join(work, 'ran'), { force: true });

function repository(dir: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"name":"named","version":"1.0.0","type":"module"}\n');
  writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n');
  plain(dir, 'init', '--quiet', '--initial-branch=main');
  plain(dir, 'add', '--all');
  plain(dir, 'commit', '--quiet', '-m', 'seed');
  return dir;
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'recurrsive-git-'));
  // No test reads the settings of the person who runs it
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(work, 'global'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  writeFileSync(join(work, 'global'), '');
  repo = repository(join(work, 'repo'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(work, { recursive: true, force: true });
});

const LIST = ['ls-files', '--others', '--exclude-standard'];
const checkOut = (): string[] => ['worktree', 'add', '--detach', '--quiet', join(work, `tree-${readdirSync(work).length}`), 'HEAD'];

/** The repository again, cloned without its files' contents: git fetches one when it is asked for. */
function partialClone(): void {
  const origin = repository(join(work, 'origin'));
  plain(origin, 'config', 'uploadpack.allowFilter', 'true');
  rmSync(repo, { recursive: true, force: true });
  plain(work, 'clone', '--quiet', '--no-checkout', '--filter=blob:none', `file://${origin}`, repo);
}
const WHAT_IT_LACKS = ['cat-file', 'blob', 'HEAD:a.ts'];

const TRAPS: Array<{ setting: string; set: () => void; ask: () => string[] }> = [
  { setting: 'a file-system monitor', set: () => plain(repo, 'config', 'core.fsmonitor', trap('monitor', 'printf "\\0"')), ask: () => LIST },
  {
    setting: 'a monitor in a file the configuration includes',
    set: () => {
      writeFileSync(join(work, 'included'), `[core]\n\tfsmonitor = ${trap('monitor', 'printf "\\0"')}\n`);
      plain(repo, 'config', 'include.path', join(work, 'included'));
    },
    ask: () => LIST,
  },
  { setting: 'a hook of the checkout', set: () => { trap('hook', 'true'); execFileSync('cp', ['-p', join(work, 'hook.sh'), join(repo, '.git', 'hooks', 'post-checkout')]); }, ask: checkOut },
  {
    // A `-c` option would end the filter's name at the "="
    setting: 'a filter whose name holds "="',
    set: () => {
      writeFileSync(join(repo, '.git', 'info', 'attributes'), '*.ts filter=a=b\n');
      plain(repo, 'config', 'filter.a=b.smudge', trap('filter'));
      plain(repo, 'config', 'filter.a=b.required', 'true');
    },
    ask: checkOut,
  },
  {
    setting: 'a filter in a file the configuration includes',
    set: () => {
      writeFileSync(join(repo, '.git', 'info', 'attributes'), '*.ts filter=x\n');
      writeFileSync(join(work, 'included'), `[filter "x"]\n\tsmudge = ${trap('filter')}\n`);
      plain(repo, 'config', 'include.path', join(work, 'included'));
    },
    ask: checkOut,
  },
  {
    setting: 'a checker of signatures',
    set: () => {
      const signed = plain(repo, 'cat-file', 'commit', 'HEAD').replace(/\n\n/, '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n none\n -----END PGP SIGNATURE-----\n\n');
      writeFileSync(join(work, 'signed'), signed);
      plain(repo, 'update-ref', 'HEAD', plain(repo, 'hash-object', '-t', 'commit', '-w', join(work, 'signed')).trim());
      plain(repo, 'config', 'log.showSignature', 'true');
      plain(repo, 'config', 'gpg.program', trap('checker', 'exit 1'));
    },
    ask: () => ['log', '-1', '--format=%ct'],
  },
  {
    setting: 'the other end of a partial clone whose remote is a path',
    set: () => { partialClone(); plain(repo, 'config', 'remote.origin.uploadpack', trap('transport', 'exit 1')); },
    ask: () => WHAT_IT_LACKS,
  },
  {
    setting: 'a remote that is itself a program',
    set: () => { partialClone(); plain(repo, 'config', 'remote.origin.url', `ext::${trap('transport', 'exit 1')}`); plain(repo, 'config', 'protocol.ext.allow', 'always'); },
    ask: () => WHAT_IT_LACKS,
  },
  {
    setting: 'the command a partial clone connects with',
    set: () => { partialClone(); plain(repo, 'config', 'remote.origin.url', 'ssh://host.invalid/x'); plain(repo, 'config', 'core.sshCommand', trap('transport', 'exit 1')); },
    ask: () => WHAT_IT_LACKS,
  },
];

describe('git, asked about a repository that names programs', () => {
  for (const { setting, set, ask } of TRAPS) {
    it(`runs none for ${setting}`, async () => {
      set();
      forget();
      try { plain(repo, ...ask()); } catch { /* the trap may fail the question; that it ran is what counts */ }
      expect(ran(), 'the trap works when plain git is asked').toHaveLength(1);

      forget();
      await git(repo, ask()).catch(() => '');
      expect(ran()).toEqual([]);
    });
  }

  it('still answers: the same files, and a commit checked out as it is stored', async () => {
    for (const { set } of TRAPS.slice(0, 5)) set();
    writeFileSync(join(repo, 'é new.ts'), 'export {};\n');
    expect(await git(repo, LIST)).toBe('é new.ts\n');
    const tree = join(work, 'tree');
    await git(repo, ['worktree', 'add', '--detach', '--quiet', tree, 'HEAD']);
    expect(readFileSync(join(tree, 'a.ts'), 'utf8')).toBe('export const a = 1;\n');
    expect(ran()).toEqual([]);
  });

  it('still fetches what a partial clone lacks when the repository names no program', async () => {
    partialClone();
    expect(await git(repo, WHAT_IT_LACKS)).toBe('export const a = 1;\n');
  });

  it("keeps the person's own settings: a filter of theirs, as Git LFS is, still runs", async () => {
    writeFileSync(join(repo, '.git', 'info', 'attributes'), '*.ts filter=mine\n');
    writeFileSync(join(work, 'global'), `[filter "mine"]\n\tsmudge = ${trap('mine')}\n`);
    await git(repo, checkOut());
    expect(ran()).toEqual(['mine']);
  });

  it('is not asked when it would not take the answers: a git older than 2.31', async () => {
    plain(repo, 'config', 'core.fsmonitor', trap('monitor', 'printf "\\0"'));
    forget();
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    mkdirSync(join(work, 'bin'));
    writeFileSync(join(work, 'bin', 'git'), `#!/bin/sh\nunset GIT_CONFIG_COUNT\nexec ${real} "$@"\n`);
    chmodSync(join(work, 'bin', 'git'), 0o755);
    vi.stubEnv('PATH', `${join(work, 'bin')}:${process.env['PATH'] ?? ''}`);
    await expect(git(repo, LIST)).rejects.toThrow('git 2.31 or later');
    expect(ran()).toEqual([]);
  });
});

describe('an analysis of such a repository', () => {
  it('runs none of them, nor those of a submodule', async () => {
    plain(repo, 'submodule', 'add', '--quiet', `file://${repository(join(work, 'part'))}`, 'part');
    plain(repo, 'commit', '--quiet', '-m', 'a part');
    const monitor = trap('monitor', 'printf "\\0"');
    for (const { set } of TRAPS.slice(0, 5)) set();
    plain(join(repo, 'part'), 'config', 'core.fsmonitor', monitor);
    writeFileSync(join(repo, 'a.ts'), 'export const a = 2;\n');
    writeFileSync(join(repo, 'part', 'a.ts'), 'export const a = 3;\n');
    forget();

    const run = await analyzeProject(repo, {});
    expect(run.facts.files.map((f) => f.path)).toContain('a.ts');
    expect(run.facts.history?.commits.length ?? 0).toBeGreaterThan(0);
    const change = await analyzeChange(repo, { base: 'HEAD' });
    expect(change.head.uncommitted).toEqual(['a.ts']);
    expect(ran()).toEqual([]);
  });
});

/** The rule is only as good as the last place that asks git by itself. */
describe('who asks git about a repository', () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      if (['node_modules', 'dist', '__tests__'].includes(name)) return [];
      const path = join(dir, name);
      return statSync(path).isDirectory() ? sources(path) : /\.[mc]?tsx?$/.test(name) ? [path] : [];
    });

  it('in what reads a repository, one module', () => {
    const readers = [...readdirSync(join(ROOT, 'packages')).map((name) => join('packages', name, 'src')), join('apps', 'cli', 'src'), join('apps', 'mcp', 'src')].map((dir) => join(ROOT, dir)).filter(existsSync);
    const starts = /\b(?:exec\w*|spawn\w*|run\w*)\s*\(\s*['"`]git\b/;
    const asking = readers.flatMap(sources).filter((file) => starts.test(readFileSync(file, 'utf8'))).map((file) => relative(ROOT, file));
    expect(asking).toEqual([join('packages', 'engine', 'src', 'git.ts')]);
  });
});
