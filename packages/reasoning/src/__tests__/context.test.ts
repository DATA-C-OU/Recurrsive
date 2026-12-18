import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from '@recurrsive/engine';
import { codeContext, importedNames, ShownLines, type CodeContext, lookupFilesOf } from '../context.js';
import { Checkout } from '../excerpt.js';

let repo = '';
let context: CodeContext;

/** A small repository, analyzed by the real fact extractor. */
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'shop', version: '1.0.0', scripts: { types: 'gen-types > src/types.ts' }, dependencies: { 'csv-kit': '^1.0.0' } }, null, 2),
  'src/db.ts': [
    'export function withTransaction<T>(fn: () => Promise<T>): Promise<T> {',
    '  return fn();',
    '}',
    'export const POOL_SIZE = 5;',
  ].join('\n'),
  'src/app.ts': [
    "import { withTransaction, POOL_SIZE } from './db';",
    "import * as http from './http';",
    '',
    'export async function handler(items: string[]) {',
    '  const save = async (x: string) => withTransaction(async () => x);',
    '  for (const i of items) {',
    '    await save(i);',
    '  }',
    '  return { size: POOL_SIZE, get: http.get };',
    '}',
    '',
    'export async function other() {',
    '  const save = (y: number) => y + 1;',
    '  return save(2);',
    '}',
  ].join('\n'),
  'src/http.ts': "export function get() { return 1; }\nexport function route(app: { get: (p: string) => void }) { app.get('/health'); }\n",
  'src/types.ts': 'export type Row = { id: string };\n',
  'test/app.test.ts': "import { route } from '../src/http';\nit('serves /health', () => expect(paths).toContain('/health'));\n",
  'docs/notes.md': 'The /health endpoint answers load balancers.\n',
};

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'context-'));
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  const facts = await extractFacts(repo);
  const checkout = new Checkout(repo);
  await checkout.load(lookupFilesOf(facts));
  context = codeContext(checkout, facts);
});

afterAll(() => rm(repo, { recursive: true, force: true }));

/** The labels of what a list of lookups shows, asked from a line, leaving out the construct there. */
function shownFor(file: string, line: number, endLine?: number): string[] {
  const shown = new ShownLines();
  const c = context.construct(file, line, endLine)!;
  shown.add(c.file, c.excerpt);
  return context.firstLookups(file, line, endLine).flatMap((k) => context.answer(k, { file, line }, shown).map((e) => {
    shown.add(e.file, e.excerpt);
    return e.label;
  }));
}

describe('the first round of a debate looks up, by rule', () => {
  it('the definition of a name the line imports, in the module it comes from', () => {
    expect(context.firstLookups('src/app.ts', 5)).toContainEqual({ kind: 'definition', term: 'withTransaction' });
    expect(shownFor('src/app.ts', 5)).toContain('Definition of withTransaction (function withTransaction) at src/db.ts:1-3');
  });

  it('a constant the symbol table does not hold, through the import that brings it', () => {
    expect(shownFor('src/app.ts', 9)).toContain('Definition of POOL_SIZE (declaration) at src/db.ts:4');
  });

  it('a local name as the line sees it: the declaration in its own function, never one in another function', () => {
    const shown = new ShownLines();
    // The declaration in handler() (line 5) is what line 7 sees; the one in other() (line 13) is not
    const sites = context.answer({ kind: 'definition', term: 'save' }, { file: 'src/app.ts', line: 7 }, shown).map((e) => e.label);
    expect(sites).toEqual(['Definition of save (function save) at src/app.ts:5']);
    const fromOther = context.answer({ kind: 'definition', term: 'save' }, { file: 'src/app.ts', line: 14 }, new ShownLines()).map((e) => e.label);
    expect(fromOther).toEqual(['Definition of save (function save) at src/app.ts:13']);
  });

  it('no member or key: `http.get` and `get:` resolve through a value, which a rule cannot see', () => {
    const terms = context.firstLookups('src/app.ts', 9).map((k) => k.term);
    expect(terms).not.toContain('get');
    expect(terms).not.toContain('size');
  });

  it('where else a text the line names appears, spread over code, tests and docs, without the lines already shown', () => {
    expect(context.firstLookups('src/http.ts', 2)).toContainEqual({ kind: 'mentions', term: '/health' });
    const labels = shownFor('src/http.ts', 2);
    expect(labels).toContain('"/health" at test/app.test.ts:2');
    expect(labels).toContain('"/health" at docs/notes.md:1');
    expect(labels.some((l) => l.startsWith('"/health" at src/http.ts'))).toBe(false);
  });

  it('for a finding at the top of a file, where the file is named, with where a JSON line sits', () => {
    expect(context.firstLookups('src/types.ts', 1)).toContainEqual({ kind: 'mentions', term: 'src/types' });
    expect(shownFor('src/types.ts', 1)).toContain('"src/types" at package.json:5 (under scripts)');
  });

  it('a name defined across the project only when a debater asks, and only when it is distinctive', () => {
    const asked = context.answer({ kind: 'definition', term: 'route' }, { file: 'docs/notes.md', line: 1 }, new ShownLines()).map((e) => e.label);
    expect(asked).toEqual(['Definition of route (function route) at src/http.ts:2']);
    // Finding none is said: an absence is evidence too
    const none = context.answer({ kind: 'definition', term: 'nothingByThisName' }, { file: 'src/app.ts', line: 7 }, new ShownLines());
    expect(none.map((e) => [e.label, e.excerpt.lines.length])).toEqual([['No definition of nothingByThisName that src/app.ts:7 can reach (in its own file or a module it imports by name)', 0]]);
    expect(none[0]!.note).toBe("Nothing named nothingByThisName is defined in the project's TypeScript, JavaScript or Python code: it comes from a dependency, the runtime, or nowhere.");
  });

  it('gives the same evidence in the same order every time', () => {
    expect(shownFor('src/http.ts', 2)).toEqual(shownFor('src/http.ts', 2));
    expect(context.firstLookups('src/app.ts', 5)).toEqual(context.firstLookups('src/app.ts', 5));
  });
});

describe('importedNames', () => {
  it('reads default, named, renamed, type-only and namespace imports, and Python imports', () => {
    const names = importedNames([
      "import Shop, { cart as basket, type Row, total } from './shop';",
      "import * as fs from 'node:fs';",
      "const { join: joinPath } = require('node:path');",
      'from shop.models import Order as O, Line',
    ].join('\n'));
    expect(names.get('Shop')).toEqual({ specifier: './shop', exported: 'default' });
    expect(names.get('basket')).toEqual({ specifier: './shop', exported: 'cart' });
    expect(names.get('Row')).toEqual({ specifier: './shop', exported: 'Row' });
    expect(names.get('total')).toEqual({ specifier: './shop', exported: 'total' });
    expect(names.get('fs')).toEqual({ specifier: 'node:fs', exported: '*' });
    expect(names.get('joinPath')).toEqual({ specifier: 'node:path', exported: 'join' });
    expect(names.get('O')).toEqual({ specifier: 'shop.models', exported: 'Order' });
    expect(names.get('Line')).toEqual({ specifier: 'shop.models', exported: 'Line' });
  });
});
