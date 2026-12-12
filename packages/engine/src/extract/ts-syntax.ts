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

/** The value a `const` in scope binds a name to, when the name is bound that way and nothing nearer (a parameter) takes it. */
function constantOf(name: ts.Identifier): ts.Expression | undefined {
  for (let scope: ts.Node | undefined = name.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope) && scope.parameters.some((p) => bindingNames(p.name).includes(name.text))) return undefined;
    if (!ts.isSourceFile(scope) && !ts.isBlock(scope) && !ts.isModuleBlock(scope)) continue;
    for (const st of scope.statements) {
      if (!ts.isVariableStatement(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name.text) return d.initializer;
      }
    }
  }
  return undefined;
}

/**
 * Whether an expression is text written in the file itself: a literal, a
 * template or a concatenation of such, a choice between two of them, or a name
 * a `const` binds to one. Nothing computed while the program runs can be in it.
 */
export function isWrittenText(e: ts.Expression, depth = 0): boolean {
  const x = unwrap(e);
  if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isNumericLiteral(x)) return true;
  if (ts.isTemplateExpression(x)) return x.templateSpans.every((s) => isWrittenText(s.expression, depth));
  if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.PlusToken) return isWrittenText(x.left, depth) && isWrittenText(x.right, depth);
  if (ts.isConditionalExpression(x)) return isWrittenText(x.whenTrue, depth) && isWrittenText(x.whenFalse, depth);
  if (ts.isIdentifier(x) && depth < 4) {
    const value = constantOf(x);
    return !!value && isWrittenText(value, depth + 1);
  }
  return false;
}
