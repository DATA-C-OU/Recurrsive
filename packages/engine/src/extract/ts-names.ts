/**
 * The names a TypeScript or JavaScript module keeps what another name is
 * under: `module.exports = validate`, `export default { isAuth, limit:
 * limits.strict }`, `const check = validators.cat`. Whoever follows a name
 * to what it is (./given-names.ts) goes on from there, whatever it looks
 * for: a router, a middleware, a class, a text.
 */

import ts from 'typescript';
import type { SameAsFact } from './given-names.js';
import { calleeRef } from './ts-calls.js';
import { isModuleItself, unwrap } from './ts-syntax.js';

/** Objects are read this deep, and a module for this many names: past them it is a table of data. */
const MOST_DEEP = 4;
const MOST_NAMES = 500;

/** What a module's own code calls what it assigns to: `*` for the whole of the module, `create` for `exports.create`. */
function exportedAs(left: ts.Expression): string | undefined {
  if (isModuleItself(left)) return '*';
  if (!ts.isPropertyAccessExpression(left)) return undefined;
  const on = left.expression;
  return isModuleItself(on) || (ts.isIdentifier(on) && on.text === 'exports') ? left.name.text : undefined;
}

/** The names of a module's top level that are other names there. */
export function sameNames(sf: ts.SourceFile, file: string): SameAsFact[] {
  const same: SameAsFact[] = [];
  const keep = (name: string, value: ts.Expression, deep: number): void => {
    if (same.length >= MOST_NAMES) return;
    const x = unwrap(value);
    const is = calleeRef(x);
    if (is !== undefined) {
      if (is !== name && !/^(\.|this\b|undefined$)/.test(is)) same.push({ file, name, is });
      return;
    }
    if (!ts.isObjectLiteralExpression(x) || deep === MOST_DEEP) return;
    for (const p of x.properties) {
      if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) continue;
      const as = name === '*' ? p.name.text : `${name}.${p.name.text}`;
      if (ts.isShorthandPropertyAssignment(p)) {
        if (as !== p.name.text) same.push({ file, name: as, is: p.name.text });
      } else if (ts.isPropertyAssignment(p)) keep(as, p.initializer, deep + 1);
    }
  };
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) keep(d.name.text, d.initializer, 0);
    } else if (ts.isExportAssignment(st)) keep(st.isExportEquals ? '*' : 'default', st.expression, 0);
    else if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const name = exportedAs(st.expression.left);
      if (name !== undefined) keep(name, st.expression.right, 0);
    }
  }
  return same;
}
