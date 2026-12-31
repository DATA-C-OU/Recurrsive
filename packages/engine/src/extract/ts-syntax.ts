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

/** Operators that give a flag, and nothing of what they compare. */
export const FLAG_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.InstanceOfKeyword, ts.SyntaxKind.InKeyword,
]);
/** Operators that give one side or the other (`a && b`, `a || b`, `a ?? b`). */
export const EITHER_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

/** Whether an operator gives what is on its left a value (`=`, `+=`, `??=`…). */
export const isAssignment = (operator: ts.SyntaxKind): boolean => operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment;

/** `module.exports`, given the whole of what the module is. */
export const isModuleItself = (e: ts.Expression): boolean => ts.isPropertyAccessExpression(e) && e.name.text === 'exports' && ts.isIdentifier(e.expression) && e.expression.text === 'module';

/** What a declaration starts its name with, past what else the same statement gives it to: `express()` in `const app = module.exports = express()`. */
export function initialOf(d: ts.VariableDeclaration | ts.ParameterDeclaration): ts.Expression | undefined {
  let value = d.initializer && unwrap(d.initializer);
  while (value && ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) value = unwrap(value.right);
  return value;
}

/** What an expression is kept as where it is written: `const routes = …`, `export default …`, `exports.create = …`, `module.exports = …` (`*`, the whole module), or each of several (`const app = module.exports = …`). */
export function keptAs(e: ts.Node): string[] {
  const parent = e.parent as ts.Node | undefined;
  if (!parent) return [];
  if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) return keptAs(parent);
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return [parent.name.text];
  if (ts.isExportAssignment(parent)) return ['default'];
  if (!ts.isBinaryExpression(parent) || parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken || parent.right !== e) return [];
  return [...exportedAs(parent.left), ...keptAs(parent)];
}

/** What another file takes a value by that is given to this: `create` for `exports.create`, `*` for `module.exports`. */
function exportedAs(to: ts.Expression): string[] {
  if (!ts.isPropertyAccessExpression(to)) return [];
  if (isModuleItself(to)) return ['*'];
  return isModuleItself(to.expression) || (ts.isIdentifier(to.expression) && to.expression.text === 'exports') ? [to.name.text] : [];
}

/**
 * The arm of the nearest `if`, `? :` or `switch` a node is written in, as
 * that statement's place and the arm's number; undefined for a node in none.
 */
export function armOf(n: ts.Node): string | undefined {
  for (let at = n; at.parent && !ts.isSourceFile(at.parent); at = at.parent) {
    const above = at.parent;
    if (ts.isCaseOrDefaultClause(above)) return `${above.pos}`;
    const arms: Array<ts.Node | undefined> = ts.isIfStatement(above) ? [above.thenStatement, above.elseStatement] : ts.isConditionalExpression(above) ? [above.whenTrue, above.whenFalse] : [];
    const arm = arms.indexOf(at);
    if (arm >= 0) return `${above.pos}:${arm}`;
  }
  return undefined;
}

/** The name an expression starts from, where it is written: `validators` in `validators.cat`, `validate` in `validate(schema)`. */
export function rootNameOf(e: ts.Expression): ts.Identifier | undefined {
  let at = unwrap(e);
  while (ts.isPropertyAccessExpression(at) || ts.isCallExpression(at)) at = unwrap(at.expression);
  return ts.isIdentifier(at) ? at : undefined;
}

/** A function written where it is handed over. */
export const isCallback = (n: ts.Node | undefined): n is ts.ArrowFunction | ts.FunctionExpression => n !== undefined && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));

/** The parts of a template that write a placeholder's number or name, not a value: `$${params.length + 1}`. */
export function placeholderSpans(template: ts.TemplateExpression): Set<ts.Expression> {
  const spans = new Set<ts.Expression>();
  let before = template.head.text;
  for (const span of template.templateSpans) {
    if (/[$?:@]$/.test(before)) spans.add(span.expression);
    before = span.literal.text;
  }
  return spans;
}

/** What binds a name in a file: a variable, a parameter, a name in a destructuring pattern, a function, a class, an enum, an import. */
export type Binding =
  | ts.VariableDeclaration
  | ts.ParameterDeclaration
  | ts.BindingElement
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ClassDeclaration
  | ts.EnumDeclaration
  | ts.ImportClause
  | ts.NamespaceImport
  | ts.ImportSpecifier
  | ts.ImportEqualsDeclaration;

/** Each name a variable or a parameter binds, kept under it with what binds it (the declaration, or the element of its pattern), unless the name is kept already. */
function keepBound(owner: ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement, into: Map<string, Binding>): void {
  if (ts.isIdentifier(owner.name)) {
    if (!into.has(owner.name.text)) into.set(owner.name.text, owner);
    return;
  }
  for (const element of owner.name.elements) if (!ts.isOmittedExpression(element)) keepBound(element, into);
}

/** A scope whose statements declare names: a file, a block, a namespace's body, a `case`. */
type StatementScope = ts.SourceFile | ts.Block | ts.ModuleBlock | ts.CaseClause | ts.DefaultClause;

/**
 * What each scope declares, read once for each scope: a name is looked up,
 * not searched for among the statements each time it is written. Ten
 * thousand calls on a name took a walk of the file each.
 */
const declaredBy = new WeakMap<ts.Node, Map<string, Binding>>();
const hoistedBy = new WeakMap<ts.Node, Map<string, Binding>>();

/** The names a block's own statements bind, each with its first binding: a `const`, `let` or `var`, a function, a class, an enum, an import. */
function declaredIn(scope: StatementScope): Map<string, Binding> {
  const known = declaredBy.get(scope);
  if (known) return known;
  const names = new Map<string, Binding>();
  const keep = (name: string | undefined, binding: Binding): void => {
    if (name !== undefined && !names.has(name)) names.set(name, binding);
  };
  for (const st of scope.statements) {
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) keepBound(d, names);
    else if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) keep(st.name?.text, st);
    else if (ts.isImportEqualsDeclaration(st)) keep(st.name.text, st);
    else if (ts.isImportDeclaration(st) && st.importClause) {
      const clause = st.importClause;
      keep(clause.name?.text, clause);
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named)) keep(named.name.text, named);
      if (named && ts.isNamedImports(named)) for (const specifier of named.elements) keep(specifier.name.text, specifier);
    }
  }
  declaredBy.set(scope, names);
  return names;
}

/** The `var`s anywhere in a function's body (or a file) outside the functions and classes nested in it: each belongs to the whole of it. */
function hoistedIn(body: ts.Node): Map<string, Binding> {
  const known = hoistedBy.get(body);
  if (known) return known;
  const names = new Map<string, Binding>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isVariableDeclarationList(node) && !(node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) {
      for (const d of node.declarations) keepBound(d, names);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  hoistedBy.set(body, names);
  return names;
}

/** The binding of `text` a variable declares: the declaration itself, or the element of its destructuring pattern. */
function bound(owner: ts.VariableDeclaration, text: string): Binding | undefined {
  if (ts.isIdentifier(owner.name)) return owner.name.text === text ? owner : undefined;
  const names = new Map<string, Binding>();
  keepBound(owner, names);
  return names.get(text);
}

/** The names a function's parameters bind, read once for each function. */
const parametersOf = new WeakMap<ts.Node, Map<string, Binding>>();
function parameterNames(fn: ts.SignatureDeclaration): Map<string, Binding> {
  let names = parametersOf.get(fn);
  if (names) return names;
  names = new Map();
  for (const p of fn.parameters) keepBound(p, names);
  parametersOf.set(fn, names);
  return names;
}

/**
 * The declaration a name refers to where it is written: its nearest binding in
 * the scopes that enclose it, as the language resolves names (a block's
 * `const`, `let`, function or class; a loop's or a `catch`'s variable; a
 * function's parameters and its `var`s; the file's declarations and imports).
 * Undefined when the file binds it nowhere it can be seen from (a global, or a
 * name declared in another scope). A name read anywhere else in the file under
 * the same spelling is another binding, and never answers for this one.
 */
export function declarationOf(name: ts.Identifier): Binding | undefined {
  const text = name.text;
  for (let scope: ts.Node | undefined = name.parent; scope; scope = scope.parent) {
    let found: Binding | undefined;
    if (ts.isFunctionLike(scope)) {
      found = parameterNames(scope).get(text);
      if (!found && 'body' in scope && scope.body) found = hoistedIn(scope.body).get(text);
      if (!found && ts.isFunctionExpression(scope) && scope.name?.text === text) found = scope;
    } else if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope) || ts.isCaseClause(scope) || ts.isDefaultClause(scope)) {
      found = declaredIn(scope).get(text) ?? (ts.isSourceFile(scope) ? hoistedIn(scope).get(text) : undefined);
    } else if ((ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) && scope.initializer && ts.isVariableDeclarationList(scope.initializer)) {
      for (const d of scope.initializer.declarations) found ??= bound(d, text);
    } else if (ts.isCatchClause(scope) && scope.variableDeclaration) {
      found = bound(scope.variableDeclaration, text);
    }
    if (found) return found;
  }
  return undefined;
}

/** The module named by `require('m')` or `import('m')`, awaited or not, or by a property of what it gives. */
export function loadedModule(e: ts.Expression): string | undefined {
  let x = unwrap(e);
  while (ts.isPropertyAccessExpression(x)) x = unwrap(x.expression);
  if (!ts.isCallExpression(x) || x.arguments.length !== 1) return undefined;
  const loads = x.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(x.expression) && x.expression.text === 'require');
  const spec = x.arguments[0]!;
  return loads && ts.isStringLiteralLike(spec) ? spec.text : undefined;
}

/**
 * The module a binding takes its value from: an `import` of it (default,
 * named or namespace), `import x = require('m')`, or a variable set to what
 * `require('m')` or `import('m')` gives, a property of it, or a name
 * destructured from it. Undefined for any other binding.
 */
export function moduleOf(binding: Binding): string | undefined {
  const specOf = (d: ts.ImportDeclaration | ts.JSDocImportTag): string | undefined => (ts.isStringLiteral(d.moduleSpecifier) ? d.moduleSpecifier.text : undefined);
  if (ts.isImportClause(binding)) return specOf(binding.parent);
  if (ts.isNamespaceImport(binding)) return specOf(binding.parent.parent);
  if (ts.isImportSpecifier(binding)) return specOf(binding.parent.parent.parent);
  if (ts.isImportEqualsDeclaration(binding)) {
    const ref = binding.moduleReference;
    return ts.isExternalModuleReference(ref) && ts.isStringLiteral(ref.expression) ? ref.expression.text : undefined;
  }
  let owner: ts.Node = binding;
  while (ts.isBindingElement(owner)) owner = owner.parent.parent;
  return ts.isVariableDeclaration(owner) && owner.initializer ? loadedModule(owner.initializer) : undefined;
}

/** The function a name is bound by as one of its parameters, and which: undefined for the first itself, `1` for the second, `0.app` for a property of the first. */
export function parameterFor(binding: ts.Node): { fn: ts.SignatureDeclaration; argument?: string } | undefined {
  const property = ts.isBindingElement(binding) && ts.isParameter(binding.parent.parent) ? binding : undefined;
  const parameter = property ? property.parent.parent as ts.ParameterDeclaration : ts.isParameter(binding) ? binding : undefined;
  if (!parameter) return undefined;
  const at = parameter.parent.parameters.indexOf(parameter);
  const argument = property ? `${at}.${(property.propertyName ?? property.name).getText()}` : at === 0 ? undefined : `${at}`;
  return { fn: parameter.parent, ...(argument !== undefined ? { argument } : {}) };
}

/** The function whose own code a node is in. */
export function functionAround(node: ts.Node): ts.FunctionLikeDeclaration | undefined {
  for (let at = node.parent as ts.Node | undefined; at; at = at.parent) if (ts.isFunctionLike(at)) return 'body' in at ? at : undefined;
  return undefined;
}

/** What a function's own code gives back: what each `return` gives, or the whole of an arrow function's body. */
export function returnedFrom(fn: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [unwrap(fn.body)];
  const given: ts.Expression[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression) given.push(unwrap(n.expression));
    ts.forEachChild(n, visit);
  };
  visit(fn.body);
  return given;
}

/** The items of a list the file writes, where it is written or by the name a `const` keeps it under. */
function writtenItems(list: ts.Expression): readonly ts.Expression[] {
  const x = unwrap(list);
  const written = ts.isIdentifier(x) ? constantOf(x) : x;
  const value = written && unwrap(written);
  return value && ts.isArrayLiteralExpression(value) ? value.elements : [];
}

/** What a list gone through is made of at most: past it, it is data. */
const MOST_TURNS = 100;

/**
 * What the names a call uses are on each turn of the loop it is in, when
 * that goes through a list the file writes: for `routes.forEach((r) =>
 * app.use(r.path, r.router))`, one reading of an expression per item of
 * `routes`, which gives `r.path` as the item writes it. One reading, of
 * everything as it stands, for a call in no such loop.
 */
export function turnsAround(call: ts.Node): Array<(e: ts.Expression) => ts.Expression> {
  let named: ts.BindingName | undefined;
  let items: readonly ts.Expression[] = [];
  for (let at = call.parent as ts.Node | undefined; at && !named && !ts.isSourceFile(at); at = at.parent) {
    if (ts.isForOfStatement(at) && ts.isVariableDeclarationList(at.initializer)) {
      named = at.initializer.declarations[0]?.name;
      items = writtenItems(at.expression);
    } else if (ts.isFunctionLike(at)) {
      const by = at.parent;
      if (!ts.isCallExpression(by) || by.arguments[0] !== at || !ts.isPropertyAccessExpression(by.expression) || !/^(forEach|map)$/.test(by.expression.name.text)) break;
      named = at.parameters[0]?.name;
      items = writtenItems(by.expression.expression);
    }
  }
  if (!named || items.length === 0 || items.length > MOST_TURNS) return [(e) => e];
  const binding = named.parent;
  return items.map((item) => {
    const of = (value: ts.Expression, property: string): ts.Expression | undefined => {
      const x = unwrap(value);
      const p = ts.isObjectLiteralExpression(x) ? x.properties.find((one) => one.name && (ts.isIdentifier(one.name) || ts.isStringLiteral(one.name)) && one.name.text === property) : undefined;
      return p && ts.isPropertyAssignment(p) ? p.initializer : p && ts.isShorthandPropertyAssignment(p) ? p.name : undefined;
    };
    const read = (e: ts.Expression): ts.Expression | undefined => {
      const x = unwrap(e);
      if (ts.isPropertyAccessExpression(x)) {
        const on = read(x.expression);
        return on && of(on, x.name.text);
      }
      const bound = ts.isIdentifier(x) ? declarationOf(x) : undefined;
      if (bound === binding) return item;
      return bound && ts.isBindingElement(bound) && bound.parent === named ? of(item, (bound.propertyName ?? bound.name).getText()) : undefined;
    };
    return (e) => read(e) ?? e;
  });
}

/** The value a `const` binds a name to, where the name is written and that `const` is its binding. */
export function constantOf(name: ts.Identifier): ts.Expression | undefined {
  const binding = declarationOf(name);
  if (!binding || !ts.isVariableDeclaration(binding) || !ts.isVariableDeclarationList(binding.parent)) return undefined;
  return binding.parent.flags & ts.NodeFlags.Const ? initialOf(binding) : undefined;
}

/** A file of the project's own that an import gives as its text: by a path, a stylesheet or what a bundler is asked to hand over as it is. */
const OWN_TEXT = /^\.{1,2}\/.*(\.(css|scss|sass|less|styl)(\?[\w&=-]*)?|\?(inline|raw))$/;

/** What a name another file gives is called here: `SCRIPT`, `texts.SCRIPT`; undefined for a name of this file, or what is computed. */
export function givenByImport(x: ts.Expression): string | undefined {
  let root: ts.Expression = x;
  while (ts.isPropertyAccessExpression(root)) root = root.expression;
  const binding = ts.isIdentifier(root) ? declarationOf(root) : undefined;
  return binding && moduleOf(binding) !== undefined ? chainText(x) : undefined;
}

/**
 * Whether an expression is text written in the code: a literal, a template or
 * a concatenation of such, a choice between two of them, one of them as JSON,
 * or a name a `const` binds to one. Nothing computed while the program runs
 * can be in it.
 *
 * @param elsewhere - Takes the names other files give that the text is made with. Without it, such a name is
 *   not known to be text; with it, the answer holds where each of them is (`./written-texts.ts` asks the project).
 */
export function isWrittenText(e: ts.Expression, elsewhere?: Set<string>, depth = 0): boolean {
  const x = unwrap(e);
  const written = (part: ts.Expression): boolean => isWrittenText(part, elsewhere, depth);
  if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isNumericLiteral(x)) return true;
  if (ts.isTemplateExpression(x)) return x.templateSpans.every((s) => written(s.expression));
  if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.PlusToken) return written(x.left) && written(x.right);
  if (ts.isConditionalExpression(x)) return written(x.whenTrue) && written(x.whenFalse);
  // The same text, written another way; of a value written out in the code (`JSON.stringify({ a: 1 })`), the text of it
  if (ts.isCallExpression(x)) {
    const callee = chainText(x.expression) ?? '';
    const [of, ...more] = x.arguments;
    if (of === undefined || !/^(JSON\.stringify|String)$/.test(callee)) return false;
    return more.length === 0 ? written(of) || (callee === 'JSON.stringify' && isWrittenValue(of, elsewhere, depth)) : callee === 'JSON.stringify' && isWrittenValue(of, elsewhere, depth) && more.every((m) => isWrittenValue(m, elsewhere, depth));
  }
  const value = ts.isIdentifier(x) && depth < 4 ? constantOf(x) : undefined;
  if (value && isWrittenText(value, elsewhere, depth + 1)) return true;
  // A file of the project's own taken as the text it holds (`import css from './embed.css?inline'`) is written in the repository
  const imported = ts.isIdentifier(x) ? declarationOf(x) : undefined;
  if (imported && OWN_TEXT.test(moduleOf(imported) ?? '')) return true;
  const given = elsewhere && givenByImport(x);
  if (given !== undefined) elsewhere?.add(given);
  return given !== undefined;
}

/** Whether a value is written out in the code: text, a number, a truth value, nothing, or a list or an object of such, under names written there too. */
function isWrittenValue(e: ts.Expression, elsewhere: Set<string> | undefined, depth: number): boolean {
  const x = unwrap(e);
  const written = (part: ts.Expression): boolean => isWrittenValue(part, elsewhere, depth);
  if (x.kind === ts.SyntaxKind.TrueKeyword || x.kind === ts.SyntaxKind.FalseKeyword || x.kind === ts.SyntaxKind.NullKeyword) return true;
  if (ts.isPrefixUnaryExpression(x)) return ts.isNumericLiteral(x.operand);
  if (ts.isArrayLiteralExpression(x)) return x.elements.every((el) => !ts.isSpreadElement(el) && written(el));
  if (ts.isObjectLiteralExpression(x)) return x.properties.every((p) => ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && written(p.initializer));
  const kept = ts.isIdentifier(x) && depth < 4 ? constantOf(x) : undefined;
  if (kept && !isWrittenText(kept, undefined, depth + 1)) return isWrittenValue(kept, elsewhere, depth + 1);
  return isWrittenText(x, elsewhere, depth);
}

/** The text of a string written without parts (`'x'`, a template with no substitution), or undefined. */
export function stringValue(node: ts.Node | undefined): string | undefined {
  if (!node) return undefined;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/**
 * Dotted text of a callee (`a.b.c`), or undefined when not a plain chain.
 * Kept per node: every link of a long chain asks for the text of what is to
 * its left, and reading that again for each link is the chain's length squared.
 */
const chainTexts = new WeakMap<ts.Expression, string | null>();
export function chainText(expr: ts.Expression): string | undefined {
  const known = chainTexts.get(expr);
  if (known !== undefined) return known ?? undefined;
  const text = readChainText(expr);
  chainTexts.set(expr, text ?? null);
  return text;
}

function readChainText(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (expr.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  if (ts.isPropertyAccessExpression(expr)) {
    const left = chainText(expr.expression);
    return left === undefined ? undefined : `${left}.${expr.name.text}`;
  }
  if (ts.isCallExpression(expr)) {
    const left = chainText(expr.expression);
    return left === undefined ? undefined : `${left}()`;
  }
  if (ts.isNonNullExpression(expr) || ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr)) {
    return chainText(expr.expression);
  }
  return undefined;
}

/** A template's text and what is written into it, in order; a placeholder's number (`$${n}`) is text of its own. */
export function templatePieces(x: ts.TemplateExpression): Array<string | ts.Expression> {
  const placeholders = placeholderSpans(x);
  return [x.head.text, ...x.templateSpans.flatMap((s) => [placeholders.has(s.expression) ? '0' : s.expression, s.literal.text])];
}

/** The operands of `a + b + c`, in order. */
export function concatenated(x: ts.BinaryExpression): ts.Expression[] {
  const pieces: ts.Expression[] = [];
  let at: ts.Expression = x;
  while (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    pieces.push(unwrap(at.right));
    at = unwrap(at.left);
  }
  pieces.push(at);
  return pieces.reverse();
}
