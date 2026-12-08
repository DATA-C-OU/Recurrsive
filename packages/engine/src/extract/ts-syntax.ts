/**
 * Small readings of TypeScript syntax that more than one part of the
 * extractor needs.
 */

import ts from 'typescript';

/** The name an expression starts from: `a` in `a.b().c`, `this` in `this.x`. */
export function rootIdentifier(expr: ts.Expression): string | undefined {
  let e: ts.Expression = expr;
  for (;;) {
    if (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) {
      e = e.expression;
    } else break;
  }
  if (ts.isIdentifier(e)) return e.text;
  if (e.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  return undefined;
}

/** Every name a binding introduces: the identifier itself, or each name of a destructuring pattern. */
export function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bindingNames(e.name)));
}

/** Whether a declaration carries a modifier (`export`, `default`, `async`…). */
export const hasModifier = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  !!(ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === kind));

/** An expression without what wraps it and changes nothing about what it is: `await`, parentheses, `as`, `!`, `satisfies`. */
export function unwrap(e: ts.Expression): ts.Expression {
  let x = e;
  while (ts.isAwaitExpression(x) || ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x) || ts.isSatisfiesExpression(x)) x = x.expression;
  return x;
}
