/**
 * Two rules every source of the product keeps, read from the syntax tree of
 * each file, so that the next list or the next sort keeps them too.
 *
 * No list is spread into a call. `into.push(...items)` and
 * `Math.max(...numbers)` hand each item over as an argument, and a call
 * takes about 120,000 of them: a repository with more imports, routes or
 * findings than that ended its analysis with "Maximum call stack size
 * exceeded". A list is added with `appendAll`, measured with `largest`
 * (both of @recurrsive/core), or is on the list below with what bounds it.
 *
 * No text is ordered by the language of the machine. `a.localeCompare(b)`
 * with no language asks the process for one, and a Czech one sorts "ch"
 * after "h": the same analysis listed its files, routes and findings in
 * another order there. What an analysis lists is ordered with `inTextOrder`.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

const ROOT = resolve(import.meta.dirname, '../../../..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (['node_modules', 'dist', '.next', '__tests__'].includes(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|spec|d)\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Every source file of every app and package, parsed. */
function everySource(): ts.SourceFile[] {
  const roots = ['apps', 'packages'].flatMap((top) =>
    readdirSync(join(ROOT, top)).map((name) => join(ROOT, top, name, 'src')).filter((path) => { try { return statSync(path).isDirectory(); } catch { return false; } }));
  return roots.flatMap(sources).map((file) => ts.createSourceFile(relative(ROOT, file), readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
}

/** The places of a kind in every source, as `file: the code`, with the code on one line. */
function places(found: (node: ts.Node) => ts.Node | undefined): string[] {
  const out: string[] = [];
  for (const sf of everySource()) {
    const visit = (node: ts.Node): void => {
      const hit = found(node);
      if (hit) out.push(`${sf.fileName}: ${hit.getText(sf).replace(/\s+/g, ' ')}`);
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

/** Whether what is spread is the enclosing function's own rest parameter, handed on as it came. */
function handsOnItsOwnArguments(spread: ts.SpreadElement): boolean {
  if (!ts.isIdentifier(spread.expression)) return false;
  const name = spread.expression.text;
  for (let above: ts.Node | undefined = spread.parent; above; above = above.parent) {
    if (ts.isFunctionLike(above) && above.parameters.some((p) => p.dotDotDotToken !== undefined && ts.isIdentifier(p.name) && p.name.text === name)) return true;
  }
  return false;
}

/** Where a spread stays, with what keeps the list short. Matched by file and a piece of the call. */
const BOUNDED: Array<{ file: string; text: string; why: string }> = [
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.get(...of)', why: 'the values of one statement the code writes: none or one' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.all(...of, limit, offset)', why: 'the values of one statement the code writes: at most three' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.all(...params)', why: 'the values of one statement the code writes: one or two' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.all(...bindParams)', why: 'the values a query binds: SQLite takes at most 32,766 and refuses more itself' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.run(...bindParams)', why: 'the values a query binds: SQLite takes at most 32,766 and refuses more itself' },
];

/** Where text is ordered by the reader's own language, with why. */
const IN_THE_READERS_LANGUAGE: Array<{ file: string; text: string; why: string }> = [
  { file: 'apps/dashboard/src/app/page.tsx', text: 'a.name.localeCompare(b.name)', why: 'project names, listed in a browser for the person reading them' },
  { file: 'apps/dashboard/src/app/page.tsx', text: "(b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? '')", why: 'timestamps, which every language orders alike' },
  { file: 'apps/dashboard/src/lib/projects-context.tsx', text: 'a.name.localeCompare(b.name)', why: 'project names, listed in a browser for the person reading them' },
  { file: 'apps/dashboard/src/lib/projects-context.tsx', text: "(b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? '')", why: 'timestamps, which every language orders alike' },
];

const allowedBy = (list: ReadonlyArray<{ file: string; text: string }>) => (place: string): boolean =>
  list.some((entry) => place.startsWith(`${entry.file}: `) && place.includes(entry.text));
const stale = (list: ReadonlyArray<{ file: string; text: string }>, found: readonly string[]): string[] =>
  list.filter((entry) => !found.some((place) => place.startsWith(`${entry.file}: `) && place.includes(entry.text))).map((entry) => `${entry.file}: ${entry.text}`);

describe('a list as long as a repository makes it', () => {
  const spreads = places((node) =>
    ts.isSpreadElement(node) && (ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent))
      && !ts.isArrayLiteralExpression(node.expression) && !handsOnItsOwnArguments(node)
      ? node.parent
      : undefined);

  it('is never spread into a call', () => {
    expect(spreads.filter((place) => !allowedBy(BOUNDED)(place)), 'add a list with appendAll, measure it with largest, or list the call with what bounds it').toEqual([]);
  });

  it('every call on the list still exists (a stale entry would excuse nothing and hide nothing)', () => {
    expect(stale(BOUNDED, spreads)).toEqual([]);
  });
});

describe('text an analysis lists', () => {
  const inTheMachinesLanguage = places((node) =>
    ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'localeCompare' && node.arguments.length < 2
      ? node
      : undefined);

  it('is never ordered by the language of the machine', () => {
    expect(inTheMachinesLanguage.filter((place) => !allowedBy(IN_THE_READERS_LANGUAGE)(place)), 'order it with inTextOrder, or list the line with why the reader\'s own language is right').toEqual([]);
  });

  it('every line on the list still exists', () => {
    expect(stale(IN_THE_READERS_LANGUAGE, inTheMachinesLanguage)).toEqual([]);
  });
});
