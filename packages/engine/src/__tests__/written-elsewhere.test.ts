/**
 * Text one file keeps and another uses is as much the project's own as text
 * written where it is used. Found by Recurrsive on itself, 2026-12-24: the
 * script that applies the theme chosen is a constant of one module, put into
 * the head of two applications' pages, and was reported as HTML injected from
 * dynamic values.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const lines = (...l: string[]): string => `${l.join('\n')}\n`;

/** What a project puts into its pages, shells and evaluations: where, and whether it is made as the program runs. */
async function sinks(files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-written-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'package.json': '{ "name": "app", "type": "module" }', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { facts } = await analyzeProject(root, { gitHistory: false });
  return facts.dangerous.map((d) => `${d.loc.file}:${d.loc.line} ${d.dynamic ? 'dynamic' : 'written'}`).sort();
}

const page = lines;
const html = (value: string): string => `<script dangerouslySetInnerHTML={{ __html: ${value} }} />`;

describe('text kept in one file and used in another', () => {
  it('is written text through a name, a renamed one, a default, a module kept whole, and a file that passes it on', async () => {
    expect(await sinks({
      'src/theme.ts': lines("const KEY = 'theme';", 'export const SCRIPT = `apply("${KEY}")`;', 'export { SCRIPT as START };', "export default '<b>fixed</b>';"),
      'src/index.ts': lines("export * from './theme.js';", "export { START as BEGIN } from './theme.js';"),
      'src/page.tsx': page(
        "import bold, { SCRIPT, START as first } from './theme.js';", "import * as theme from './theme.js';", "import { SCRIPT as passed, BEGIN } from './index.js';",
        `export const A = () => ${html('SCRIPT')};`, `export const B = () => ${html('first')};`, `export const C = () => ${html('bold')};`,
        `export const D = () => ${html('theme.SCRIPT')};`, `export const E = () => ${html('passed')};`, `export const F = () => ${html('BEGIN + `;${SCRIPT}`')};`,
      ),
    })).toEqual([4, 5, 6, 7, 8, 9].map((line) => `src/page.tsx:${line} written`));
  });

  it('is written where the text it is made with is of a third file, and is not where any part is computed', async () => {
    expect(await sinks({
      'src/keys.ts': lines("export const KEY = 'theme';", 'export const NOW = String(Date.now());', "export let CHANGING = 'a';"),
      'src/theme.ts': lines("import { CHANGING, KEY, NOW } from './keys.js';", 'export const FIXED = `get(${JSON.stringify(KEY)})`;', 'export const AT = `at(${NOW}, "${KEY}")`;', 'export const LATER = `set(${CHANGING})`;'),
      'src/page.tsx': page("import { AT, FIXED, LATER, MISSING } from './theme.js';", "import { text } from 'some-package';", `export const A = () => ${html('FIXED')};`, `export const B = () => ${html('AT')};`, `export const C = () => ${html('LATER')};`, `export const D = () => ${html('MISSING')};`, `export const E = () => ${html('text')};`, `export const F = ({ FIXED }: { FIXED: string }) => ${html('FIXED')};`),
    })).toEqual(['src/page.tsx:3 written', 'src/page.tsx:4 dynamic', 'src/page.tsx:5 dynamic', 'src/page.tsx:6 dynamic', 'src/page.tsx:7 dynamic', 'src/page.tsx:8 dynamic']);
  });

  it('ends where two files make their texts of each other', async () => {
    expect(await sinks({
      'src/a.ts': lines("import { B } from './b.js';", 'export const A = `${B}`;'),
      'src/b.ts': lines("import { A } from './a.js';", 'export const B = `${A}`;'),
      'src/page.tsx': page("import { A } from './a.js';", `export const P = () => ${html('A')};`),
    })).toEqual(['src/page.tsx:2 dynamic']);
  });

  it('holds for a shell, an evaluation and an assignment to a page too', async () => {
    expect(await sinks({
      'src/commands.ts': lines("export const LIST = 'git tag --list';", "export const CODE = '1 + 1';", "export const EMPTY = '<p>none</p>';"),
      'src/run.ts': lines(
        "import { execSync } from 'node:child_process';", "import { CODE, EMPTY, LIST } from './commands.js';",
        'export const tags = () => execSync(LIST);', 'export const sorted = (by: string) => execSync(`${LIST} --sort=${by}`);',
        'export const two = () => eval(CODE);', 'export const f = (body: string) => new Function(body);', 'export const g = () => new Function(CODE);',
        'export function clear(el: HTMLElement) { el.innerHTML = EMPTY; }',
      ),
    })).toEqual(['src/run.ts:3 written', 'src/run.ts:4 dynamic', 'src/run.ts:5 written', 'src/run.ts:6 dynamic', 'src/run.ts:7 written', 'src/run.ts:8 written']);
  });
});
