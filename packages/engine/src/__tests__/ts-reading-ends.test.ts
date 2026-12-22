/**
 * Reading TypeScript, JavaScript and a project's own files ends, whatever
 * they hold; a file that cannot be read is named and the rest is read; and
 * the same file is read the same way wherever and whenever it is read.
 *
 * Each case here ended an analysis, lost a project's routes without a word,
 * was read on one run and not the next, or held the reader from seconds to
 * minutes, before the reading was given bounds (the review of the
 * TypeScript reader, 2026-12-22). A case of time that came back would not
 * fail an assertion: it would run out of the test's time.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject, extractFacts } from '../index.js';
import type { AnalysisRun, FactCache } from '../index.js';
import { boundaryDirective } from '../facts.js';
import { MAX_ROUTES, OutOfTime, Reading, stretched, timeFor } from '../reading.js';
import { extractTypeScript } from '../extract/typescript.js';
import type { TsFileFacts } from '../extract/typescript.js';
import { MAX_CONFIG_DEPTH, MAX_SOURCE_DEPTH } from '../extract/ts-parse.js';
import { MAX_FOLLOWED } from '../extract/ts-object-reconstruction.js';
import { MAX_DOUBLE_STARS } from '../extract/patterns.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-ts-reading-ends-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

const analyzed = async (files: Record<string, string>): Promise<AnalysisRun> => analyzeProject(await project(files), { gitHistory: false });

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const times = <T>(n: number, each: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => each(i));
const routes = (run: AnalysisRun): string[] => run.facts.endpoints.map((e) => `${e.method} ${e.path}`).sort();
const notRead = (run: AnalysisRun): string[] => run.facts.stats.parseErrors.map((e) => `${e.file}: ${e.error}`);

/** A small product with two routes: what must still be read when another file of the project cannot be. */
const PRODUCT = {
  'package.json': '{"name":"shop","private":true,"dependencies":{"express":"^4.19.0"}}',
  'src/routes.ts': lines(
    "import express from 'express';",
    'const app = express();',
    "app.post('/users', (req, res) => { res.json(db.insert(req.body)); });",
    "app.post('/orders', (req, res) => { res.json(db.insert(req.body)); });",
  ),
};
const PRODUCT_ROUTES = ['POST /orders', 'POST /users'];
const TOO_DEEP = `its code is nested more than ${MAX_SOURCE_DEPTH} levels deep`;

describe('a file the reader cannot read', () => {
  it('is named, and the rest of the project is read, whichever reader it was', async () => {
    const deep = (open: string, close: string): string => `${open.repeat(20_000)}${close.repeat(20_000)}`;
    const cases: Array<{ files: Record<string, string>; named: string[] }> = [
      // each of these ended the whole analysis: its reader was outside anything that catches
      { files: { 'package.json': 'null' }, named: [] },
      { files: { 'lib/package.json': `{"name":"lib","exports":${deep('[', ']')}}` }, named: [] },
      { files: { 'api/swagger.yaml': lines('swagger: "2.0"', 'basePath: 2', 'paths:', '  /users:', '    get: {}') }, named: [] },
      { files: { 'docker-compose.yml': lines('services:', '  web:', '    image: nginx', '    environment:', '      A: { toString: 1 }') }, named: [] },
      { files: { 'tsconfig.json': deep('[', ']') }, named: [`tsconfig.json: its data is nested more than ${MAX_CONFIG_DEPTH} levels deep`] },
      { files: { 'biome.json': deep('[', ']') }, named: [`biome.json: its data is nested more than ${MAX_CONFIG_DEPTH} levels deep`] },
      { files: { 'src/sum.ts': `// recurrsive-ignore security.x -- a reason\nexport const sum = 1${' + 1'.repeat(20_000)};\n` }, named: [`src/sum.ts: ${TOO_DEEP}`] },
    ];
    for (const { files, named } of cases) {
      const run = await analyzed({ ...PRODUCT, ...files });
      expect(routes(run), Object.keys(files).join()).toEqual(PRODUCT_ROUTES);
      expect(notRead(run), Object.keys(files).join()).toEqual(named);
    }
  });

  it('leaves the parser as it was: the next file is read from its start', async () => {
    // The parser ran out of stack in these parentheses and kept what it had learned of them (where no arrow function
    // starts) for the next file it was given: `(req, res) => …` at those places were then read as expressions, and
    // the routes of the product were lost while the file still counted as read
    const hostile = `export const deep = ${'('.repeat(3000)}1${')'.repeat(3000)};\n`;
    expect(() => extractTypeScript('src/a.ts', hostile)).toThrow(TOO_DEEP);
    expect(extractTypeScript('src/routes.ts', PRODUCT['src/routes.ts']).endpoints.map((e) => e.path)).toEqual(['/users', '/orders']);

    const run = await analyzed({ ...PRODUCT, 'src/a.ts': hostile });
    expect(routes(run)).toEqual(PRODUCT_ROUTES);
    expect(notRead(run)).toEqual([`src/a.ts: ${TOO_DEEP}`]);
  });

  it('is one the parser does not finish in the time a file of its size is given', async () => {
    // sixteen kilobytes of `<,` in a .tsx held the parser a minute, and nothing bounded a parse
    const run = await analyzed({ ...PRODUCT, 'src/held.tsx': `const a = ${'<,'.repeat(8000)};\n` });
    expect(routes(run)).toEqual(PRODUCT_ROUTES);
    expect(notRead(run)).toEqual(['src/held.tsx: reading it took longer than the 3 s a file of its size is given']);
    // on a machine that keeps the reader waiting the file is read once more, with up to eight times the watch
  }, 90_000);

  it('keeps nothing of it for the next analysis', async () => {
    const kept = new Map<string, TsFileFacts>();
    const cache: FactCache = { get: (path) => kept.get(path), set: (path, _content, facts) => { kept.set(path, facts); } };
    const root = await project({ ...PRODUCT, 'src/a.ts': `export const deep = ${'('.repeat(3000)}1${')'.repeat(3000)};\n` });
    const facts = await extractFacts(root, { gitHistory: false, cache });
    expect(facts.stats.parseErrors.map((e) => e.file)).toEqual(['src/a.ts']);
    expect([...kept.keys()]).toEqual(['src/routes.ts']);
    expect(kept.get('src/routes.ts')?.endpoints).toHaveLength(2);
  });
});

describe('code nested deeper than any code is', () => {
  const shapes: Record<string, (depth: number) => string> = {
    parentheses: (d) => `export const b = ${'('.repeat(d)}1${')'.repeat(d)};\n`,
    'arrow functions': (d) => `export const b = ${'() => '.repeat(d)}1;\n`,
    blocks: (d) => `${'{'.repeat(d)}${'}'.repeat(d)}\nexport const b = 1;\n`,
    arrays: (d) => `export const b = ${'['.repeat(d)}${']'.repeat(d)};\n`,
    'a sum': (d) => `export const b = 1${' + 1'.repeat(d)};\n`,
    'a chain': (d) => `export const b = a${'.b'.repeat(d)};\n`,
  };

  it('is refused the same way every time, where the stack once decided', () => {
    // 1,500 nested blocks were not read by a process's first analysis and read by its second; a worker thread read
    // what the main thread did not. Of 10,663 files of 26 real projects the deepest written by hand has 58 levels, a minified bundle 225
    for (const [name, shape] of Object.entries(shapes)) {
      expect(() => extractTypeScript('src/b.ts', shape(200)), name).not.toThrow();
      for (const depth of [MAX_SOURCE_DEPTH + 20, 2200, 24_000]) {
        expect(() => extractTypeScript('src/b.ts', shape(depth)), `${name}, ${depth}`).toThrow(TOO_DEEP);
        expect(() => extractTypeScript('src/b.ts', shape(depth)), `${name}, ${depth} again`).toThrow(TOO_DEEP);
      }
    }
  });
});

describe('a file made to cost the TypeScript reader', () => {
  it('reads a boundary directive past any number of comments, moving forward only', () => {
    // as a pattern, each comment more doubled the ways to take the comments apart: thirty held the reader 29 s
    const comments = times(60, (i) => `/* ${i} */`).join('\n');
    expect(boundaryDirective(`${comments}\nexport const a = 1;\n`)).toBeUndefined();
    expect(boundaryDirective(`${comments}\n'use client';\nexport const a = 1;\n`)).toBe('client');
    expect(boundaryDirective(`// a line\n/* a block */\n"use server"\nexport async function f() {}\n`)).toBe('server');
    expect(boundaryDirective(`'use strict';\n// then\n'use client';\n`)).toBe('client');
    expect(boundaryDirective(`\uFEFF'use client'\n`)).toBe('client');
    // a directive is a module's first statement: one after code is a string
    expect(boundaryDirective(`import x from 'x';\n'use client';\n`)).toBeUndefined();
    expect(boundaryDirective(`/* never closed\n'use client';\n`)).toBeUndefined();
    expect(boundaryDirective('')).toBeUndefined();
  });

  it('follows a type made of the same type twice once, and a name set from the same name twice once', () => {
    // type T0 = T1 & T1, T1 = T2 & T2 … : read along every way to the last, 22 levels took 13 s
    const types = lines(
      ...times(60, (i) => `type T${i} = T${i + 1} & T${i + 1};`),
      'type T60 = { id: string; name: string; email: string; role: string };',
      'declare const from: T0;',
      'export const copy: T0 = { id: from.id, name: from.name, email: from.email };',
    );
    expect(extractTypeScript('src/a.ts', types).objectReconstructions.map((r) => r.omittedFields)).toEqual([['role']]);
    const names = lines(
      'interface User { id: string; name: string; email: string; role: string }',
      'declare const c: boolean;',
      ...times(60, (i) => `const a${i} = c ? a${i + 1} : a${i + 1};`),
      'declare const a60: User;',
      'export const copy: User = { id: a0.id, name: a0.name, email: a0.email };',
    );
    expect(extractTypeScript('src/a.ts', names).objectReconstructions.map((r) => r.omittedFields)).toEqual([['role']]);
  });

  it('follows a type through so many names and no further, the same on every run', () => {
    const chain = (length: number): string => lines(
      ...times(length, (i) => `type T${i} = T${i + 1} & { f${i}: string };`),
      `type T${length} = { id: string; name: string; email: string; role: string };`,
      'declare const from: T0;',
      'export const copy: T0 = { id: from.id, name: from.name, email: from.email };',
    );
    expect(extractTypeScript('src/a.ts', chain(MAX_FOLLOWED - 2)).objectReconstructions).toHaveLength(1);
    // five thousand types, each made of the next, went down with the stack until it ran out
    expect(extractTypeScript('src/a.ts', chain(5000)).objectReconstructions).toEqual([]);
    expect(extractTypeScript('src/a.ts', chain(5000)).objectReconstructions).toEqual([]);
  });

  it('reads what a function returns early on once, however many calls ask', () => {
    // each of k blocking calls reread the k early returns before it, and each of those the whole body: 400 took 35 s
    const k = 800;
    const source = lines(
      "import { readFileSync } from 'fs';",
      'export function load(a: boolean, p: string) {',
      ...times(k, () => '  if (a) return;'),
      ...times(k, () => '  readFileSync(p);'),
      '}',
    );
    const read = extractTypeScript('src/a.ts', source).performance.filter((p) => p.kind === 'blocking_call');
    // an early return that returns nothing it found set does not make what follows run once
    expect(read).toHaveLength(k);
    expect(read.some((p) => p.once)).toBe(false);
    // and still tells the call that runs once from the one that runs every time
    const once = lines(
      "import { readFileSync } from 'fs';",
      'let held: string | undefined;',
      'export function config(p: string) {',
      '  if (held) return held;',
      '  held = readFileSync(p, "utf8");',
      '  return held;',
      '}',
      'export function everyTime(p: string) {',
      '  return readFileSync(p, "utf8");',
      '}',
    );
    const blocking = extractTypeScript('src/b.ts', once).performance.filter((p) => p.kind === 'blocking_call');
    expect(blocking.map((p) => `line ${p.loc.line}${p.once ? ', once' : ''}`)).toEqual(['line 5, once', 'line 9']);
  });

  it('finds what a name refers to in a scope read once, however many names ask', () => {
    // every `x.method()` searched the statements around it for `x`: 10,000 of them (156 KB) took 72 s
    const logs = lines(...times(20_000, () => 'console.log(1);'));
    expect(extractTypeScript('src/a.ts', logs).endpoints).toEqual([]);
    const many = lines(
      "import express from 'express';",
      'const app = express();',
      ...times(5000, (i) => `app.post('/r${i}', (req, res) => { res.json(db.insert(req.body)); });`),
    );
    expect(extractTypeScript('src/routes.ts', many).endpoints).toHaveLength(5000);
  });

  it('reads the text of a long chain once per link', () => {
    // each link asked for the text of everything to its left: forty chains of 2,000 links took 9 s
    const source = lines(...times(40, (i) => `export const b${i} = a${'.b'.repeat(MAX_SOURCE_DEPTH - 20)};`));
    expect(() => extractTypeScript('src/a.ts', source)).not.toThrow();
  });

  it('refuses a file whose controllers multiply into more routes than a project is read to have', async () => {
    // 400 paths on a controller and 400 on each method are 160,000 routes from 6 KB: 185 s and 1.2 GB
    const controller = (name: string, n: number): string => lines(
      "import { Controller, Get } from '@nestjs/common';",
      `@Controller([${times(n, (i) => `'c${i}'`).join(', ')}])`,
      `export class ${name} {`,
      `  @Get([${times(n, (i) => `'m${i}'`).join(', ')}])`,
      '  list() { return []; }',
      '}',
    );
    const run = await analyzed({ ...PRODUCT, 'src/many.controller.ts': controller('Many', 400), 'src/few.controller.ts': controller('Few', 3) });
    expect(notRead(run)).toEqual([`src/many.controller.ts: its controllers lead to more than ${MAX_ROUTES.toLocaleString('en')} routes`]);
    expect(run.facts.endpoints).toHaveLength(9 + PRODUCT_ROUTES.length);
  });

  it('reads no more routes than that from all the files together, and names where it stopped', async () => {
    const controller = (name: string): string => lines(
      "import { Controller, Get } from '@nestjs/common';",
      `@Controller([${times(180, (i) => `'${name}${i}'`).join(', ')}])`,
      `export class ${name} {`,
      `  @Get([${times(180, (i) => `'m${i}'`).join(', ')}])`,
      '  list() { return []; }',
      '}',
    );
    // two files of 32,400 routes each: the second takes the project past 50,000
    const run = await analyzed({ 'package.json': '{"name":"p","private":true}', 'src/a.controller.ts': controller('A'), 'src/b.controller.ts': controller('B') });
    expect(run.facts.endpoints).toHaveLength(MAX_ROUTES);
    expect(notRead(run)).toEqual([`src/b.controller.ts: the project is read to have more than ${MAX_ROUTES.toLocaleString('en')} routes: those from this file on were not read`]);
  });
});

describe('a project file made to cost its reader', () => {
  it('matches files against the patterns a linter is told to leave out, whatever the patterns', async () => {
    // each `**` more in one pattern multiplied the time by the depth of the path: ten of them and one file forty directories deep took 56 s
    const deepFile = `${times(40, (i) => `d${i}`).join('/')}/a.ts`;
    const pattern = `${'**/'.repeat(10)}x`;
    const run = await analyzed({ ...PRODUCT, '.eslintignore': `${pattern}\nlegacy/**\n`, [deepFile]: 'export const a = 1;\n', 'legacy/old.ts': 'export const old = 1;\n' });
    expect(routes(run)).toEqual(PRODUCT_ROUTES);
    // a pattern that can be matched still is
    const roleOf = (path: string): string | undefined => run.facts.files.find((f) => f.path === path)?.role;
    expect(roleOf('legacy/old.ts')).toBe('vendored');
    expect(roleOf(deepFile)).toBe('source');
  });

  it('says a pattern of the ignore file it cannot match is not one', async () => {
    const line = (stars: number): string => `security.hardcoded-credential ${'**/'.repeat(stars)}x.ts -- written by a tool`;
    const run = await analyzed({ ...PRODUCT, '.recurrsiveignore': lines(line(MAX_DOUBLE_STARS), line(10)), [`${times(40, (i) => `d${i}`).join('/')}/a.ts`]: 'export const a = 1;\n' });
    expect(run.facts.suppressions.map((s) => s.loc.line)).toEqual([1]);
    expect(run.facts.invalidSuppressions.map((s) => `line ${s.loc.line}: ${s.problem}`)).toEqual([`line 2: Write the path pattern with at most ${MAX_DOUBLE_STARS} \`**\`: one with more is not applied.`]);
  });

  it('reads what four hundred services share once each', async () => {
    // an environment written once and referred to by every service was read service by service, and its lines
    // searched from the top of the file for each name: 400 services (21 KB) took 13 s
    const compose = lines(
      'x-env: &env',
      ...times(40, (i) => `  NAME_${i}: value`),
      'services:',
      ...times(400, (i) => [`  s${i}:`, '    image: nginx', '    environment: *env']).flat(),
    );
    const run = await analyzed({ ...PRODUCT, 'docker-compose.yml': compose });
    expect(routes(run)).toEqual(PRODUCT_ROUTES);
    expect(notRead(run)).toEqual([]);
  });

  it('reads a file of blank lines line by line', async () => {
    // "the start of a line, then any space" also took the line breaks: every blank line was a start tried to the end of the blank run
    const blank = '\n'.repeat(40_000);
    const run = await analyzed({
      ...PRODUCT,
      '.env.example': `${blank}API_URL=\n`,
      'Dockerfile': `FROM node:22\n${blank}ENV PORT=3000\n`,
      '.github/workflows/ci.yml': `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm test\n${blank}      - uses: someone/action@v1\n`,
      'go.mod': `module example.com/p\n${blank}require example.com/q v1.0.0\n`,
    });
    expect(routes(run)).toEqual(PRODUCT_ROUTES);
    expect(notRead(run)).toEqual([]);
    expect(run.facts.docs.filter((d) => d.kind === 'env_example').map((d) => d.keys)).toEqual([['API_URL']]);
    expect(run.facts.containers.map((c) => c.baseImages.map((b) => b.image))).toEqual([['node:22']]);
    expect(run.facts.ci.map((c) => ({ jobs: c.jobs, unpinned: c.unpinnedActions.map((a) => a.ref) }))).toEqual([{ jobs: ['build'], unpinned: ['someone/action@v1'] }]);
  });
});

describe('a project made to cost what joins its files', () => {
  const rulesOf = (run: AnalysisRun): string[] => [...new Set(run.findings.map((f) => String(f.metadata?.['rule_id'])))].sort();
  const pkg = (extra: Record<string, unknown> = {}): string => JSON.stringify({ name: 'p', private: true, ...extra });

  it('reads a module of twenty thousand exports, and what imports it whole', async () => {
    // each export searched the file's statements and the statements that export; each use of the module read every export again: 40,000 took 45 s to read and 44 s to join
    const run = await analyzed({
      'package.json': pkg(),
      'src/all.ts': lines(...times(10_000, (i) => `export const c${i} = ${i};`), ...times(10_000, (i) => `const d${i} = ${i};`), ...times(10_000, (i) => `export { d${i} };`)),
      'src/use.ts': "import * as all from './all';\nexport const used = all.c1;\n",
    });
    expect(run.facts.exports.filter((e) => e.file === 'src/all.ts')).toHaveLength(20_000);
    expect(run.facts.exports.filter((e) => e.file === 'src/all.ts' && e.usedLocally)).toEqual([]);
    expect(notRead(run)).toEqual([]);
  });

  it('holds ten thousand routes that end alike against an API description of as many', async () => {
    // kept by their last segment alone, routes that all end in an id were each held against all: 20,000 took 26 s
    const description = { openapi: '3.0.0', info: { title: 't', version: '1' }, paths: Object.fromEntries(times(10_000, (i) => [`/r${i}/{id}`, { get: { responses: { 200: { description: 'ok' } } } }])) };
    const run = await analyzed({
      'package.json': pkg({ dependencies: { express: '^4.19.0' } }),
      'openapi.json': JSON.stringify(description),
      'src/routes.ts': lines("import express from 'express';", 'const app = express();', 'function answer(req, res) { res.end(); }', ...times(10_000, (i) => `app.get('/r${i}/:id', answer);`), "app.get('/extra/:id', answer);"),
    });
    expect(run.facts.endpoints).toHaveLength(10_001);
    // the one route the description leaves out is the one reported
    const drift = run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.spec-drift');
    expect(drift.map((f) => f.description.split('\n')[0])).toEqual(['1 of 10001 routes in code is missing from openapi.json.']);
  });

  it('says nothing of a version range too long to be one, and still tells two ranges apart', async () => {
    // two ranges are held against each other alternative by alternative: two of 2,000 took 103 s
    const long = times(2000, (i) => `^${i + 1}.0.0`).join(' || ');
    const manifests = (a: string, b: string): Record<string, string> => ({
      'package.json': pkg({ workspaces: ['a', 'b'] }),
      'a/package.json': JSON.stringify({ name: 'a', dependencies: { left: a } }),
      'b/package.json': JSON.stringify({ name: 'b', dependencies: { left: b } }),
      'a/index.ts': 'export const a = 1;\n',
    });
    expect(rulesOf(await analyzed(manifests(long, `${long} || ^9999.0.0`)))).not.toContain('dependency.version-drift');
    expect(rulesOf(await analyzed(manifests('^9.0.0', '^10.0.0')))).toContain('dependency.version-drift');
    expect(rulesOf(await analyzed(manifests('^3.23.0', '^3.24.0')))).not.toContain('dependency.version-drift');
  });

  it('finds the line each of ten thousand requirements is declared on in one pass', async () => {
    // every name was looked for on every line: 20,000 took 6.8 s
    const run = await analyzed({ 'requirements.txt': lines(...times(10_000, (i) => `package-${i}==1.0.${i}`)), 'app/main.py': 'import os\n' });
    const [manifest] = run.facts.packages;
    expect(Object.keys(manifest?.dependencies ?? {})).toHaveLength(10_000);
    expect(manifest?.dependencyLines?.['package-0']).toBe(1);
    expect(manifest?.dependencyLines?.['package-9999']).toBe(10_000);
  });

  it('holds each import against the names it could be written with, of ten thousand a configuration defines', async () => {
    // every import was held against every name: 20,000 of each took 10 s
    const run = await analyzed({
      'package.json': pkg(),
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: Object.fromEntries(times(10_000, (i) => [`@a${i}/*`, [`src/a${i}/*`]])) } }),
      'src/a7/x.ts': 'export const x = 1;\n',
      'src/use.ts': lines(...times(10_000, (i) => `import '@a${i}/x';`)),
    });
    expect(run.facts.imports.filter((i) => i.resolved).map((i) => `${i.specifier} > ${i.resolved}`)).toEqual(['@a7/x > src/a7/x.ts']);
    // a name the project defines is never a package its manifest does not declare
    expect(rulesOf(run)).not.toContain('dependency.undeclared-import');
  });
});

describe('a reading', () => {
  const file = (path: string, bytes = 10): { path: string; bytes: number } => ({ path, bytes });

  it('gives what the reader made of a file, or what it is told to give with the file named and why', () => {
    const reading = new Reading();
    expect(reading.file(file('a.json'), () => 1, 0)).toBe(1);
    expect(reading.file(file('b.json'), () => { throw new Error('it holds no object'); }, 0)).toBe(0);
    const overflow = (): number => overflow() + 1;
    expect(reading.file(file('c.json'), overflow, 0)).toBe(0);
    // a file two readers could not read for the same reason is named once
    expect(reading.file(file('b.json'), () => { throw new Error('it holds no object'); }, 0)).toBe(0);
    expect(reading.notRead).toEqual([
      { file: 'b.json', error: 'it holds no object' },
      { file: 'c.json', error: 'it is nested deeper than it can be read' },
    ]);
  });

  it('reads the files one after another, names the one its reader threw on, and reads those after it', () => {
    let restored = 0;
    const reading = new Reading(() => { restored++; });
    const files = times(200, (i) => file(`f${i}.ts`));
    const asked: string[] = [];
    const read = (some: Array<{ path: string }>): string[] => some.map((f) => {
      asked.push(f.path);
      if (f.path === 'f70.ts') throw new Error('it is not code');
      return f.path;
    });
    const made = reading.each(files, read);
    expect(made).toEqual(files.filter((f) => f.path !== 'f70.ts').map((f) => f.path));
    expect(reading.notRead).toEqual([{ file: 'f70.ts', error: 'it is not code' }]);
    // each file is read once, the one at fault too: what was read before it is kept, not read again
    expect(asked).toEqual(files.map((f) => f.path));
    // the readers are put back as they were after the file they did not finish
    expect(restored).toBe(1);
  });

  /** A machine that gives the reader all the time the clock counts: its time ran out, and it had had it. */
  const unshared = (): number => performance.now();
  /** Holds the thread for a time without the processor, as a machine busy with other work does to a reader. */
  const kept = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

  it('names the file that held its reader, and reads those before and after it', () => {
    const reading = new Reading(undefined, unshared);
    const started = Date.now();
    const read = (some: Array<{ path: string }>): string[] => some.map((f) => {
      // would spin for a minute: nothing in the reader itself gives up
      if (f.path === 'slow.ts') while (Date.now() - started < 60_000) { /* a pattern that never ends does this */ }
      return f.path;
    });
    const asked: string[] = [];
    const counted = (some: Array<{ path: string }>): string[] => { asked.push(...some.map((f) => f.path)); return read(some); };
    expect(reading.each([file('a.ts'), file('slow.ts', 100), file('b.ts')], counted)).toEqual(['a.ts', 'b.ts']);
    // held once for the time it is given, not once with the others and once more alone
    expect(asked).toEqual(['a.ts', 'slow.ts', 'b.ts']);
    expect(reading.notRead).toEqual([{ file: 'slow.ts', error: 'reading it took longer than the 3 s a file of its size is given' }]);
  }, 20_000);

  it('stops a reader that holds a file longer than a file of its size is given', () => {
    expect(timeFor(0)).toBe(3000);
    expect(timeFor(1_000_000)).toBe(13_000);
    const reading = new Reading(undefined, unshared);
    const started = Date.now();
    let asked = 0;
    // would spin for a minute: nothing in the reader itself gives up
    const spin = (): number => { asked++; while (Date.now() - started < 60_000) { /* a pattern that never ends does this */ } return 1; };
    expect(reading.file(file('slow.txt', 100), spin, 0)).toBe(0);
    // stopped when its time was up, and not given the file again: the time was its own
    expect(asked).toBe(1);
    expect(reading.notRead).toEqual([{ file: 'slow.txt', error: 'reading it took longer than the 3 s a file of its size is given' }]);
    // and reads the next file
    expect(reading.file(file('next.txt'), () => 2, 0)).toBe(2);
  }, 20_000);

  it('reads a file once more when the machine kept its reader waiting, the watch stretched by how slow it was', () => {
    // a loaded machine took six seconds over a file that reads in half of one, and the analysis lost its routes
    let restored = 0;
    const reading = new Reading(() => { restored++; });
    const given: number[] = [];
    const read = (): string => {
      given.push(stretched(1000));
      // the clock runs out while the reader waits its turn: it has had none of its time
      if (given.length === 1) kept(timeFor(100) + 300);
      return 'read';
    };
    expect(reading.file(file('routes.ts', 100), read, 'not read')).toBe('read');
    expect(reading.notRead).toEqual([]);
    // read twice, the readers put back in between, and a reader that keeps a watch of its own told to stretch it the second time
    expect(given).toEqual([1000, 8000]);
    expect(restored).toBe(1);
    expect(stretched(1000)).toBe(1000);
  }, 30_000);

  it('stretches the watch by as much as the machine was slow, whatever the measure comes to', () => {
    // a machine that gives the reader a third of the time: the watch is stretched three times, by a number that is no whole one
    const reading = new Reading(undefined, () => performance.now() / 3);
    const given: number[] = [];
    const started = Date.now();
    const read = (): string => {
      given.push(stretched(1000));
      // spins past its watch the first time, and reads the second
      if (given.length === 1) while (Date.now() - started < 60_000) { /* held by the machine, not by the file */ }
      return 'read';
    };
    expect(reading.file(file('routes.ts', 100), read, 'not read')).toBe('read');
    expect(reading.notRead).toEqual([]);
    expect(given).toHaveLength(2);
    expect(given[1]).toBeGreaterThan(2500);
    expect(given[1]).toBeLessThan(3500);
  }, 30_000);

  it('reads it once more among the others too, and names it when the second reading fails', () => {
    const reading = new Reading();
    const asked: string[] = [];
    const read = (some: Array<{ path: string }>): string[] => some.map((f) => {
      asked.push(f.path);
      if (f.path === 'waited.ts' && asked.filter((path) => path === f.path).length === 1) kept(timeFor(3 * 10) + 300);
      if (f.path === 'broken.ts') { if (asked.filter((path) => path === f.path).length === 1) kept(timeFor(3 * 10) + 300); else throw new Error('it is not code'); }
      return f.path;
    });
    expect(reading.each([file('a.ts'), file('waited.ts'), file('b.ts')], read)).toEqual(['a.ts', 'waited.ts', 'b.ts']);
    expect(reading.each([file('broken.ts'), file('c.ts')], read)).toEqual(['c.ts']);
    expect(asked).toEqual(['a.ts', 'waited.ts', 'waited.ts', 'b.ts', 'broken.ts', 'broken.ts', 'c.ts']);
    expect(reading.notRead).toEqual([{ file: 'broken.ts', error: 'it is not code' }]);
  }, 30_000);

  it('holds a reader that keeps a watch of its own to the same: its words when it had its time, the file once more when it had not', () => {
    const ranOut = (): never => { throw new OutOfTime('the parser did not finish it in the 1 s a file of its size is given', 200); };
    // the parser's watch ran out and the processor had been the reader's: the file is at fault, in the parser's words
    const held = new Reading(undefined, unshared);
    let asked = 0;
    expect(held.file(file('held.py'), () => { asked++; kept(250); return ranOut(); }, 'not read')).toBe('not read');
    expect(asked).toBe(1);
    expect(held.notRead).toEqual([{ file: 'held.py', error: 'the parser did not finish it in the 1 s a file of its size is given' }]);
    // it ran out while the reader waited its turn: read once more
    const waited = new Reading();
    asked = 0;
    expect(waited.file(file('waited.py'), () => { asked++; if (asked === 1) { kept(250); return ranOut(); } return 'read'; }, 'not read')).toBe('read');
    expect(asked).toBe(2);
    expect(waited.notRead).toEqual([]);
  });
});
