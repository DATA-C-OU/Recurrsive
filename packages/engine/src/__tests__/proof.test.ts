/**
 * A fix is proven by the rule that asks for it, on real analyses of a real
 * repository: the finding is gone and nothing came in its place; and what
 * only makes a rule silent (code that does not parse, a suppression, a file
 * taken from its sight) is told from a fix.
 */

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeProject } from '../pipeline.js';
import { ImpossibleEdit, isGone, proveFix, whereTheyMeet, withEdits, type LineEdit } from '../proof.js';
import { parses } from '../syntax.js';
import { PRODUCT } from '#core';

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'shop', private: true, main: 'src/index.ts', dependencies: { express: '^5.1.0', pg: '^8.16.0' } }, null, 2),
  'package-lock.json': JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: {} }),
  'README.md': '# Shop\n',
  'src/title.ts': "export const TITLE = 'Orders';\n",
  'src/old.ts': "export function oldTitle(name: string): string {\n  return `The orders of ${name}`;\n}\n",
  'src/index.ts': [
    "import express from 'express';",
    "import { Pool } from 'pg'; import { TITLE } from './title.js';",
    'const app = express(); app.locals.title = TITLE;',
    'const db = new Pool();',
    "app.get('/orders', async (req, res) => {",
    '  const found = await db.query(`SELECT * FROM orders WHERE name = \'${req.query.name}\'`);',
    '  res.json(found.rows);',
    '});',
    'app.listen(3000);',
    '',
  ].join('\n'),
};
const FIX: LineEdit = { file: 'src/index.ts', from: 6, to: 6, text: "  const found = await db.query('SELECT * FROM orders WHERE name = $1', [req.query.name]);" };
let root = '';
let commit = '';
let findingId = '';
let unused = '';
const prove = (...edits: LineEdit[]) => proveFix(root, { commit, findingId, edits });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'proof-'));
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  await symlink('/etc/hostname', join(root, 'outside.ts'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
  commit = git('rev-parse', 'HEAD');
  const run = await analyzeProject(root, { gitHistory: false, vulnerabilities: false });
  const found = (rule: string): string => run.findings.find((f) => f.metadata?.['rule_id'] === rule)!.id;
  findingId = found('security.sql-built-from-input');
  unused = found('architecture.unused-export');
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('a fix', () => {
  it('is proven by the rule that asks for it, given as a diff git applies, and made nowhere', async () => {
    const proof = await prove(FIX);
    expect(proof.because).toEqual([]);
    expect(proof.proven).toBe(true);
    expect(proof.report!.fixed.map((c) => c.id)).toContain(findingId);
    expect(proof.diff).toContain('--- a/src/index.ts\n+++ b/src/index.ts');
    execFileSync('git', ['apply', '--check'], { cwd: root, input: proof.diff });
    execFileSync('git', ['apply', '--check'], { cwd: root, input: proof.patch });
    expect(proof.applies).toBe(true);
    // The project itself is as it was
    expect(await readFile(join(root, 'src/index.ts'), 'utf8')).toBe(FILES['src/index.ts']);
    expect(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' }).trim().split('\n')).toHaveLength(1);
  }, 60_000);

  it('is not one that leaves the finding, or brings another', async () => {
    const other = await prove({ ...FIX, text: '  const found = await db.query(`SELECT * FROM orders WHERE title = \'${req.query.title}\'`);' });
    expect(other).toMatchObject({ proven: false, because: [expect.stringMatching(/^The rule still finds it/)] });
    const worse = await prove({ ...FIX, text: `${FIX.text}\n  eval(String(req.query.name));` });
    expect(worse).toMatchObject({ proven: false, because: [expect.stringMatching(/^It introduces 1 finding: .*security\.dynamic-code-evaluation/)] });
  }, 60_000);

  it('is not what only makes the rule silent', async () => {
    expect(await prove({ ...FIX, text: '  const found = await db.query(' })).toMatchObject({ proven: false, because: ['src/index.ts no longer parses.'], report: null });
    const excused = `  // ${PRODUCT.ignoreMarker} security.sql-built-from-input -- fine\n${FILES['src/index.ts']!.split('\n')[5]!}`;
    expect(await prove({ ...FIX, text: excused })).toMatchObject({ proven: false, because: ['src/index.ts suppresses the finding: that is a decision, and no fix.'] });
    expect(await prove()).toMatchObject({ proven: false, because: ['It changes nothing.'] });
    expect(await prove({ ...FIX, text: FILES['src/index.ts']!.split('\n')[5]! })).toMatchObject({ proven: false, because: ['It changes nothing.'] });
  }, 60_000);

  it('is shown and kept without the credentials that stand in its lines or beside them, and applies with them', async () => {
    // One the change takes out, one that stands beside it, and a private key whose header is far above
    const [password, token] = ['Vq8-rT2xLm9pZ4w', 'Kd7_pW3nXs6yB1c'];
    const material = Array.from({ length: 12 }, (_, i) => `${String.fromCharCode(65 + i)}IIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj`);
    const secret = await mkdtemp(join(tmpdir(), 'proof-secret-'));
    try {
      const run = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: secret, encoding: 'utf8' }).trim();
      const source = [`const key = \`-----BEGIN ${'PRIVATE'} KEY-----`, ...material, `-----END ${'PRIVATE'} KEY-----\`;`, `const password = '${password}';`, `const apiToken = '${token}';`, 'export const all = [key, password, apiToken];', ''];
      await writeFile(join(secret, 'index.js'), source.join('\n'));
      run('init', '--quiet', '--initial-branch=main');
      run('add', '--all');
      run('commit', '--quiet', '-m', 'base');
      const at = source.findIndex((l) => l.startsWith('const password')) + 1;
      const proof = await proveFix(secret, { commit: run('rev-parse', 'HEAD'), findingId: 'none', edits: [{ file: 'index.js', from: at, to: at, text: 'const password = process.env.PASSWORD;' }] });
      expect(proof.applies).toBe(false);
      for (const value of [password, token, ...material]) {
        expect(proof.diff).not.toContain(value);
      }
      expect(proof.diff).toContain('+const password = process.env.PASSWORD;');
      expect(proof.diff.split('\n')).toHaveLength(proof.patch.split('\n').length);
      execFileSync('git', ['apply', '--check'], { cwd: secret, input: proof.patch });
    } finally {
      await rm(secret, { recursive: true, force: true });
    }
  }, 60_000);

  it('that takes the last line of a file deletes it, and one that something still imports is no fix', async () => {
    const lines = (file: string) => FILES[file]!.split('\n').length;
    // Nothing uses it, and its rule says so: it goes, as git writes a file that goes
    const gone = await proveFix(root, { commit, findingId: unused, edits: [{ file: 'src/old.ts', from: 1, to: lines('src/old.ts'), text: '' }] });
    expect(gone.because).toEqual([]);
    expect(gone).toMatchObject({ proven: true, applies: true });
    expect(gone.diff).toContain('deleted file mode 100644');
    expect(gone.diff).toContain('--- a/src/old.ts\n+++ /dev/null');
    execFileSync('git', ['apply', '--check'], { cwd: root, input: gone.diff });
    // One that the project imports
    const needed = await prove(FIX, { file: 'src/title.ts', from: 1, to: lines('src/title.ts'), text: '' });
    expect(needed).toMatchObject({ proven: false, because: ['1 import leads to no file: src/index.ts imports `./title.js`.'] });
    // And one that was never there, which a model can make up
    const invented = await prove({ ...FIX, text: `${FIX.text}\n  (await import('./helpers/log.js')).log(found);` });
    expect(invented).toMatchObject({ proven: false, because: ['1 import leads to no file: src/index.ts imports `./helpers/log.js`.'] });
  }, 60_000);

  it('leaves a file whose being there says something', () => {
    for (const file of ['app/__init__.py', 'app/py.typed', 'data/.gitkeep']) expect(isGone(file, 'x\n', ''), file).toBe(false);
    expect(isGone('src/a.ts', 'x\n', '\n')).toBe(true);
    expect(isGone('src/a.ts', '', '')).toBe(false);
  });

  it('meets another where both are written against the same lines of a file', () => {
    const diff = (file: string, from: number, count: number): string => [`--- a/${file}`, `+++ b/${file}`, `@@ -${from},${count} +${from},${count} @@`, '-- a/other.ts', '+x', ...Array.from({ length: count - 1 }, () => ' y'), ''].join('\n');
    expect(whereTheyMeet(diff('a.ts', 10, 7), diff('a.ts', 16, 7))).toEqual(['a.ts']);
    expect(whereTheyMeet(diff('a.ts', 10, 7), diff('a.ts', 17, 7))).toEqual([]);
    expect(whereTheyMeet(diff('a.ts', 10, 7), diff('b.ts', 10, 7))).toEqual([]);
  });

  it('touches the files of the commit alone', async () => {
    for (const file of ['src/none.ts', '../elsewhere.ts', '.git/config', 'outside.ts']) {
      expect(await prove({ file, from: 1, to: 1, text: 'x' }), file).toMatchObject({ proven: false, because: [`${file} is not a file of this commit.`] });
    }
  }, 60_000);
});

describe('edits by line', () => {
  const edit = (from: number, to: number, text: string): LineEdit => ({ file: 'a.ts', from, to, text });
  it('replace, insert and delete whole lines, whatever the order they are given in, and keep the file\'s line endings', () => {
    expect(withEdits('1\n2\n3\n4\n', [edit(1, 1, 'one'), edit(3, 4, 'three')])).toBe('one\n2\nthree\n');
    expect(withEdits('1\n2\n', [edit(2, 1, 'between\n')])).toBe('1\nbetween\n2\n');
    expect(withEdits('1\r\n2\r\n3', [edit(2, 2, '')])).toBe('1\r\n3');
  });
  it('are refused where the file has no such lines, or two of them meet', () => {
    expect(() => withEdits('1\n2', [edit(3, 3, 'x')])).toThrow(ImpossibleEdit);
    expect(() => withEdits('1\n2', [edit(0, 1, 'x')])).toThrow(ImpossibleEdit);
    expect(() => withEdits('1\n2\n3', [edit(1, 2, 'x'), edit(2, 3, 'y')])).toThrow(/meet at line 2/);
  });
});

describe('whether a file parses', () => {
  it('is asked of its own language or format, and of nothing nobody reads here', () => {
    const cases: Array<[string, string, string]> = [
      ['a.ts', 'const a: number = 1;', 'const a: = 1;'], ['a.tsx', 'const a = <p>x</p>;', 'const a = <p>x;'], ['a.mjs', 'export const a = 1;', 'export const a = ;'],
      ['a.py', 'def f():\n    return 1\n', 'def f(:\n    return 1\n'], ['a.go', 'package a\n\nfunc F() int { return 1 }\n', 'package a\n\nfunc F() int { return 1\n'],
      ['a.json', '{"a": 1}', '{"a": 1'], ['a.yml', 'a: 1\n', 'a: [1\n'],
    ];
    for (const [path, whole, broken] of cases) expect([parses(path, whole), parses(path, broken)], path).toEqual([true, false]);
    expect(parses('a.rb', 'def')).toBeUndefined();
  });
});
