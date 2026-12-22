/**
 * declarationOf: the binding a name refers to where it is written, by the
 * language's scopes. Each case writes the name twice or more under different
 * bindings, and asks which one a given use refers to.
 */

import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { declarationOf, isWrittenText } from '../extract/ts-syntax.js';

/** The source file, and every identifier written `name` in it, in order. */
function uses(code: string, name: string): { sf: ts.SourceFile; ids: ts.Identifier[] } {
  const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const ids: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === name) ids.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { sf, ids };
}
/** The line (1-based) of the declaration the n-th use of `name` refers to; null when the file binds it nowhere in sight. */
function boundAt(code: string, name: string, use: number): number | null {
  const { sf, ids } = uses(code, name);
  const target = ids[use];
  if (!target) throw new Error(`no use ${use} of ${name}`);
  const binding = declarationOf(target);
  return binding ? sf.getLineAndCharacterOfPosition(binding.getStart(sf)).line + 1 : null;
}

describe('declarationOf', () => {
  it('takes the nearest scope: a parameter over the file, a block over its function', () => {
    const code = [
      'const base = 1;', //                                  line 1
      'function a(base: string) { return base; }', //        line 2
      'function b() {', //                                   line 3
      '  if (base) { let base = 2; return base; }', //       line 4
      '  return base;', //                                   line 5
      '}',
    ].join('\n');
    // uses of `base`: 0 decl l1, 1 param l2, 2 read l2, 3 read l4 (the condition), 4 decl l4, 5 read l4, 6 read l5
    expect(boundAt(code, 'base', 2)).toBe(2);
    expect(boundAt(code, 'base', 3)).toBe(1);
    expect(boundAt(code, 'base', 5)).toBe(4);
    expect(boundAt(code, 'base', 6)).toBe(1);
  });

  it('never answers with a binding of another function, and says when nothing in sight binds the name', () => {
    const code = ['function a() { const value = 1; return value; }', 'function b() { return value; }'].join('\n');
    expect(boundAt(code, 'value', 1)).toBe(1);
    expect(boundAt(code, 'value', 2)).toBeNull();
  });

  it("knows a loop's, a catch's and a destructuring's names, a var's hoisting, and imports", () => {
    const code = [
      "import { item } from './items';", //                              line 1
      'function f(list: number[]) {', //                                 line 2
      '  for (const item of list) { void item; }', //                    line 3
      '  try { void item; } catch (item) { void item; }', //             line 4
      '  if (list.length) { var later = 1; }', //                        line 5
      '  const { a: { deep } } = { a: { deep: 1 } };', //                line 6
      '  return [later, deep, item];', //                                line 7
      '}',
    ].join('\n');
    // `item`: 0 import l1, 1 decl l3, 2 read l3, 3 read l4 (try), 4 catch decl l4, 5 read l4 (catch), 6 read l7
    expect(boundAt(code, 'item', 2)).toBe(3);
    expect(boundAt(code, 'item', 3)).toBe(1);
    expect(boundAt(code, 'item', 5)).toBe(4);
    expect(boundAt(code, 'item', 6)).toBe(1);
    expect(boundAt(code, 'later', 1)).toBe(5);
    expect(boundAt(code, 'deep', 2)).toBe(6);
  });
});

describe('isWrittenText reads a name through its own binding', () => {
  const written = (code: string): boolean => {
    const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
    const last = sf.statements[sf.statements.length - 1];
    if (!last || !ts.isFunctionDeclaration(last) || !last.body) throw new Error('the last statement is a function');
    const ret = last.body.statements.find(ts.isReturnStatement);
    if (!ret?.expression) throw new Error('it returns a value');
    return isWrittenText(ret.expression);
  };

  it('a `const` of written text is written text; a nearer `let` of the same name is not, whatever the file says elsewhere', () => {
    expect(written("const key = 'abc';\nfunction f() { return key; }")).toBe(true);
    expect(written("const key = 'abc';\nfunction f() { let key = String(Date.now()); return key; }")).toBe(false);
    expect(written("const key = 'abc';\nfunction f(key: string) { return key; }")).toBe(false);
  });
});
