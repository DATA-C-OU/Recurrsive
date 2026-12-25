/**
 * Rules every source of the product keeps, and one its tests do, read from
 * the syntax tree of each file, so that the next list, sort or pattern keeps
 * them too.
 *
 * No list is spread into a call. `into.push(...items)` and
 * `Math.max(...numbers)` hand each item over as an argument, and a call
 * takes about 120,000 of them: a repository with more imports, routes or
 * findings than that ended its analysis with "Maximum call stack size
 * exceeded". A list is added with `appendAll`, measured with `largest`
 * (both of @recurrsive/core), or is on the list below with what bounds it.
 *
 * No list a map keeps is rebuilt to add to it.
 * `map.set(key, [...(map.get(key) ?? []), item])` copies the list for every
 * item, so a key that gathers n items costs n² / 2 copies: 40,000 one-line
 * files held an analysis for 14 s on that alone. An item is added with
 * `addUnder` (of @recurrsive/core), or pushed into the list the map holds.
 *
 * No pattern that reads line by line starts a line with any white space.
 * Under the `m` flag `^\s*` is tried at every line, and `\s` takes line
 * breaks too: at each of n blank lines it reads all the blank lines after
 * it, which is n² / 2 (a workflow file of 80,000 blank lines held its
 * reader 7.6 s). A line's own spaces are `[ \t]*`.
 *
 * No text is ordered by the language of the machine. `a.localeCompare(b)`
 * with no language asks the process for one, and a Czech one sorts "ch"
 * after "h": the same analysis listed its files, routes and findings in
 * another order there. What an analysis lists is ordered with `inTextOrder`.
 *
 * No test hands a bare pattern to `toMatchObject`. The matcher compares it as
 * an object with no properties of its own, which every value has:
 * `toMatchObject({ error: /refused/ })` passes whatever the error says. Text
 * is matched with `expect.stringMatching(/refused/)`. (Learned from a
 * product of the same house, where such a test had passed for weeks.)
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

const ROOT = resolve(import.meta.dirname, '../../../..');

type Kind = 'sources' | 'tests';

function filesUnder(dir: string, kind: Kind, inTests = false): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (['node_modules', 'dist', '.next', 'fixtures'].includes(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, kind, inTests || name === '__tests__');
    const isTest = inTests || /\.(test|spec)\.tsx?$/.test(name);
    return /\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name) && isTest === (kind === 'tests') ? [path] : [];
  });
}

/** Every source file, or every test, of every app and package, parsed. */
function everyFile(kind: Kind): ts.SourceFile[] {
  const roots = ['apps', 'packages'].flatMap((top) =>
    readdirSync(join(ROOT, top)).map((name) => join(ROOT, top, name, 'src')).filter((path) => { try { return statSync(path).isDirectory(); } catch { return false; } }));
  return roots.flatMap((root) => filesUnder(root, kind)).map((file) => ts.createSourceFile(relative(ROOT, file), readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
}

/** The places of a kind in every source, as `file: the code`, with the code on one line. */
function places(found: (node: ts.Node) => ts.Node | undefined, kind: Kind = 'sources'): string[] {
  const out: string[] = [];
  for (const sf of everyFile(kind)) {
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
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.get(...type)', why: 'the type a listing is asked for: none or one' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.all(...asked)', why: 'the kinds of dependence, three, and the type asked for: at most four' },
  { file: 'packages/graph/src/providers/sqlite.ts', text: '.all(...asked, limit - data.length', why: 'the kinds of dependence, three, the type asked for and a page: at most six' },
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

/** What is spread, past parentheses and a `?? []` that stands in when there is nothing yet. */
function spreadFrom(spread: ts.SpreadElement): ts.Expression {
  let from = spread.expression;
  for (;;) {
    if (ts.isParenthesizedExpression(from)) from = from.expression;
    else if (ts.isBinaryExpression(from) && from.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) from = from.left;
    else return from;
  }
}

/** `kept.set(key, …)` whose new value spreads `kept.get(…)`: what the map keeps is copied whole to add to it. */
function rebuildsWhatItKeeps(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== 'set' || node.arguments.length !== 2) return false;
  const kept = node.expression.expression.getText();
  let rebuilt = false;
  const visit = (inside: ts.Node): void => {
    if (rebuilt || ts.isFunctionLike(inside)) return;
    if (ts.isSpreadElement(inside)) {
      const from = spreadFrom(inside);
      if (ts.isCallExpression(from) && ts.isPropertyAccessExpression(from.expression) && from.expression.name.text === 'get' && from.expression.expression.getText() === kept) rebuilt = true;
    }
    ts.forEachChild(inside, visit);
  };
  visit(node.arguments[1]!);
  return rebuilt;
}

describe('a list a map keeps under a key', () => {
  it('is never rebuilt to add to it', () => {
    expect(places((node) => (rebuildsWhatItKeeps(node) ? node : undefined)), 'add the item with addUnder, or push it into the list the map holds').toEqual([]);
  });

  it('is found in each of the shapes it was written in', () => {
    const found = (code: string): boolean => {
      const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.Latest, true);
      let hit = false;
      const visit = (node: ts.Node): void => { hit ||= rebuildsWhatItKeeps(node); ts.forEachChild(node, visit); };
      visit(sf);
      return hit;
    };
    expect(found('byFile.set(f, [...(byFile.get(f) ?? []), item]);')).toBe(true);
    expect(found('this.out.set(r.id, [...(this.out.get(r.id) ?? []), r]);')).toBe(true);
    expect(found('take.set(c.file, [...(take.get(c.file) ?? []), c.n].sort((x, y) => x - y));')).toBe(true);
    expect(found('peers.set(name, new Set([...(peers.get(name) ?? []), ...asked]));')).toBe(true);
    expect(found('byFile.set(f, [item]);')).toBe(false);
    expect(found('copy.set(f, [...(original.get(f) ?? [])]);')).toBe(false);
  });
});

describe('a pattern that reads line by line', () => {
  const startsLinesWithAnySpace = (node: ts.Node): boolean => {
    if (!ts.isRegularExpressionLiteral(node)) return false;
    const closes = node.text.lastIndexOf('/');
    return node.text.slice(closes + 1).includes('m') && /\^(?:\(\?:)?\\s[*+]/.test(node.text.slice(1, closes));
  };

  it('never starts a line with white space that takes line breaks too', () => {
    expect(places((node) => (startsLinesWithAnySpace(node) ? node : undefined)), 'write a line\'s own spaces as [ \\t]*').toEqual([]);
  });

  it('is found in each of the shapes it was written in', () => {
    const found = (code: string): boolean => {
      const sf = ts.createSourceFile('a.ts', code, ts.ScriptTarget.Latest, true);
      let hit = false;
      const visit = (node: ts.Node): void => { hit ||= startsLinesWithAnySpace(node); ts.forEachChild(node, visit); };
      visit(sf);
      return hit;
    };
    expect(found(String.raw`const keys = text.matchAll(/^\s*#?\s*([A-Z_]+)\s*=/gm);`)).toBe(true);
    expect(found(String.raw`const items = text.matchAll(/^\s+-\s+(.+)$/gm);`)).toBe(true);
    expect(found(String.raw`const from = /^(?:\s*)FROM (\S+)/im.exec(text);`)).toBe(true);
    // one line at a time, or a line's own spaces
    expect(found(String.raw`const key = /^\s*([A-Z_]+)\s*=/.exec(line);`)).toBe(false);
    expect(found(String.raw`const keys = text.matchAll(/^[ \t]*([A-Z_]+)[ \t]*=/gm);`)).toBe(false);
  });
});

/** A pattern written as a value of what `toMatchObject` is handed, at any depth, and not inside a call that matches text with it. */
function matchesAnything(node: ts.Node): boolean {
  if (!ts.isRegularExpressionLiteral(node)) return false;
  let at: ts.Node = node.parent;
  while (ts.isPropertyAssignment(at) || ts.isObjectLiteralExpression(at) || ts.isArrayLiteralExpression(at) || ts.isParenthesizedExpression(at) || ts.isAsExpression(at)) at = at.parent;
  return ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === 'toMatchObject';
}

describe('a pattern in what a test expects an object to hold', () => {
  it('is matched against text, never handed over bare', () => {
    expect(places((node) => (matchesAnything(node) ? node : undefined), 'tests'), 'write expect.stringMatching(/…/)').toEqual([]);
  });

  it('would match anything: that is why', () => {
    expect({ error: 'something else' }).toMatchObject({ error: new RegExp('refused') });
    const found = (code: string): boolean => {
      const sf = ts.createSourceFile('a.test.ts', code, ts.ScriptTarget.Latest, true);
      let hit = false;
      const visit = (node: ts.Node): void => { hit ||= matchesAnything(node); ts.forEachChild(node, visit); };
      visit(sf);
      return hit;
    };
    expect(found('expect(a).toMatchObject({ error: /refused/ });')).toBe(true);
    expect(found('expect(a).toMatchObject({ list: [{ error: /refused/i }] });')).toBe(true);
    expect(found('expect(a).toMatchObject({ error: expect.stringMatching(/refused/) });')).toBe(false);
    expect(found('expect(a.error).toMatch(/refused/);')).toBe(false);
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
