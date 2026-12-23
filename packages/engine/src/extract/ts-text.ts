/**
 * Whether the text a function gives back carries what it was handed.
 *
 * Request data handed to a function is not thereby in what the function
 * returns: a helper that turns a filter into `where a = $1 and b = $2` keeps
 * the values apart from the text, and one that looks a sort key up in its
 * own table gives a name the project wrote. Both are how a query is built
 * safely. The rules that report request data inside a query, a command or a
 * page read a function of the project this way, one call from where its text
 * is used.
 *
 * The answer leans one way. What a function returns is its own when, on
 * every return, nothing it was handed is written into it; whatever is not
 * followed (what another function made of a parameter, an object spread into
 * the result) counts as carrying it.
 */

import ts from 'typescript';
import { FLAG_OPERATORS, bindingNames, placeholderSpans, rootIdentifier, unwrap } from './ts-syntax.js';

/** What is said of a returned value as a whole, beside the properties of an object. */
const WHOLE = '';
/** How often a function's names are read again for what was given from what was given. */
const PASSES = 6;

/** Functions that give a number or a flag, whatever they are asked about. */
const ASKS = new Set(['Number', 'parseInt', 'parseFloat', 'Boolean', 'BigInt', 'isNaN', 'isFinite']);
/** Methods that give a flag or a position. */
const ASKING_METHODS = new Set(['includes', 'has', 'some', 'every', 'test', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'findIndex', 'localeCompare', 'getTime']);
/** Methods that give back something their receiver holds, chosen by the one thing they are asked with: a column looked up in the project's own table. */
const CHOOSING_METHODS = new Set(['get', 'at', 'find', 'findLast', 'filter']);
/** Methods of a list that hand a callback each item, and then its position. Not `forEach`, which hands a map's or a query string's keys second. */
const ITEM_METHODS = new Set(['map', 'flatMap', 'filter', 'some', 'every', 'find', 'findLast', 'findIndex']);
/** The language's own namespaces: calling one of their functions puts nothing into them (`Object.entries(x)`). */
const NAMESPACES = new Set(['Object', 'JSON', 'Math', 'Array', 'String', 'Number', 'Date', 'Promise', 'Reflect', 'Buffer', 'Intl', 'Symbol']);

type Callback = ts.ArrowFunction | ts.FunctionExpression;
const isCallback = (n: ts.Node | undefined): n is Callback => n !== undefined && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));

/** The returns of a function itself, not of those written inside it. */
function returnsOf(fn: ts.FunctionLikeDeclaration): ts.Expression[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const out: ts.Expression[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionLike(n) || ts.isClassLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
    ts.forEachChild(n, visit);
  };
  visit(fn.body);
  return out;
}

/** Inside one function: the names that hold any of what it was handed; only its parameters, until it is followed. */
class Handed {
  private readonly names: Set<string>;
  private declared: Map<string, ts.FunctionLikeDeclaration> | undefined;
  /** The helpers whose returns are being read, so that one that calls itself ends. */
  private readonly reading = new Set<ts.Node>();

  /** @param around - Names from around the function that hold request input. */
  constructor(private readonly fn: ts.FunctionLikeDeclaration, around: Iterable<string>) {
    this.names = new Set([...around, 'arguments']);
    // A function written inside another also reads what that one was handed (a handler's request)
    for (let at: ts.Node = fn; at; at = at.parent) if (ts.isFunctionLike(at)) for (const p of at.parameters) this.hold(p.name);
  }

  /** Follow what it was handed through its code, until no other name takes any of it. */
  follow(): void {
    for (let pass = 0, before = -1; pass < PASSES && before !== this.names.size; pass++) {
      before = this.names.size;
      if (this.fn.body) this.visit(this.fn.body);
    }
  }

  /** The functions declared inside this one, by name: what they are called with is followed into their parameters. */
  private get helpers(): ReadonlyMap<string, ts.FunctionLikeDeclaration> {
    if (this.declared) return this.declared;
    const declared = this.declared = new Map<string, ts.FunctionLikeDeclaration>();
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionDeclaration(n) && n.name) declared.set(n.name.text, n);
      else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && isCallback(n.initializer)) declared.set(n.name.text, n.initializer);
      ts.forEachChild(n, visit);
    };
    if (this.fn.body) visit(this.fn.body);
    return declared;
  }

  private hold(name: ts.BindingName): void {
    for (const n of bindingNames(name)) this.names.add(n);
  }

  private holdRoot(e: ts.Expression): void {
    const root = rootOf(e);
    if (root) this.names.add(root);
  }

  /** Every name written in a pattern that is assigned to (`({ a, b: c } = x)`). */
  private holdWritten(pattern: ts.Node): void {
    if (ts.isIdentifier(pattern)) this.names.add(pattern.text);
    else ts.forEachChild(pattern, (child) => this.holdWritten(child));
  }

  /** What a loop or an assignment writes to: a name, what a pattern names, or the object a property is written in. */
  private holdTarget(target: ts.Node): void {
    if (ts.isVariableDeclarationList(target)) for (const d of target.declarations) this.hold(d.name);
    else if (ts.isObjectLiteralExpression(target) || ts.isArrayLiteralExpression(target)) this.holdWritten(target);
    else if (ts.isExpression(target)) this.holdRoot(target);
  }

  /** Every place that gives a name what was handed in: a declaration, an assignment, a loop, a call. */
  private visit(n: ts.Node): void {
    if (ts.isTypeNode(n)) return;
    if (ts.isVariableDeclaration(n)) {
      // An error says what it was thrown over
      if (ts.isCatchClause(n.parent) || (n.initializer && this.carries(n.initializer))) this.hold(n.name);
    } else if (ts.isBinaryExpression(n) && isAssignment(n.operatorToken.kind)) {
      // `seen[filter.name] = true`: the object holds the name as its key
      if (this.carries(n.right) || (ts.isElementAccessExpression(n.left) && this.carries(n.left.argumentExpression))) this.holdTarget(n.left);
    } else if (ts.isForOfStatement(n) || ts.isForInStatement(n)) {
      if (this.carries(n.expression)) this.holdTarget(n.initializer);
    } else if (ts.isCallExpression(n)) this.called(n);
    ts.forEachChild(n, (child) => this.visit(child));
  }

  /** The function an argument is: written in place, or one declared inside this one and named. */
  private callback(a: ts.Expression): ts.FunctionLikeDeclaration | undefined {
    const x = unwrap(a);
    return isCallback(x) ? x : ts.isIdentifier(x) ? this.helpers.get(x.text) : undefined;
  }

  /** What a call puts elsewhere: into a helper's parameters, a callback's, what it is called on, or another argument (`addTo(parts, filter.name)`). */
  private called(call: ts.CallExpression): void {
    const callee = unwrap(call.expression);
    const helper = ts.isIdentifier(callee) ? this.helpers.get(callee.text) : undefined;
    if (helper) return this.handHelper(helper, call.arguments);
    const receiver = ts.isPropertyAccessExpression(callee) ? callee.expression : undefined;
    const written = call.arguments.filter((a) => !this.callback(a));
    const isHanded = written.some((a) => this.carries(a));
    if (isHanded && !givesOnlyAnAnswer(callee)) {
      if (receiver && !(ts.isIdentifier(receiver) && NAMESPACES.has(receiver.text))) this.holdRoot(receiver);
      for (const a of written) this.holdRoot(a);
    }
    if (!isHanded && !(receiver && this.carries(receiver))) return;
    call.arguments.forEach((a, i) => {
      const positioned = i === 0 && ts.isPropertyAccessExpression(callee) && ITEM_METHODS.has(callee.name.text);
      this.callback(a)?.parameters.forEach((p, at) => { if (!(positioned && at === 1)) this.hold(p.name); });
    });
  }

  private handHelper(helper: ts.FunctionLikeDeclaration, given: readonly ts.Expression[]): void {
    const { parameters } = helper;
    given.forEach((a, i) => {
      if (!this.carries(a)) return;
      // A list spread over the parameters fills any from there on; a rest parameter takes every argument left
      const taken = ts.isSpreadElement(a) ? parameters.slice(i) : parameters.slice(Math.min(i, parameters.length - 1)).slice(0, 1);
      for (const p of taken) this.hold(p.name);
    });
  }

  /** Whether any of what the function was handed is in what an expression gives. */
  carries(e: ts.Node): boolean {
    const x = ts.isExpression(e) ? unwrap(e) : e;
    if (ts.isIdentifier(x)) return this.names.has(x.text);
    if (x.kind === ts.SyntaxKind.ThisKeyword) return this.names.has('this');
    if (ts.isTypeNode(x) || ts.isTypeOfExpression(x) || ts.isPrefixUnaryExpression(x) || ts.isClassLike(x)) return false;
    if (ts.isFunctionLike(x)) return this.returnCarries(x as ts.FunctionLikeDeclaration);
    if (ts.isPropertyAccessExpression(x)) return x.name.text !== 'length' && this.carries(x.expression);
    // What is read by a key is what the object holds, not the key
    if (ts.isElementAccessExpression(x)) return this.carries(x.expression);
    if (ts.isConditionalExpression(x)) return this.carries(x.whenTrue) || this.carries(x.whenFalse);
    if (ts.isBinaryExpression(x)) return !FLAG_OPERATORS.has(x.operatorToken.kind) && (this.carries(x.left) || this.carries(x.right));
    if (ts.isTemplateExpression(x)) {
      const numbered = placeholderSpans(x);
      return x.templateSpans.some((s) => !numbered.has(s.expression) && this.carries(s.expression));
    }
    if (ts.isCallExpression(x)) return this.callCarries(x);
    if (ts.isPropertyAssignment(x)) return this.carries(x.initializer) || (ts.isComputedPropertyName(x.name) && this.carries(x.name.expression));
    if (ts.isShorthandPropertyAssignment(x)) return this.carries(x.name);
    return ts.forEachChild(x, (child) => this.carries(child) || undefined) === true;
  }

  private returnCarries(fn: ts.FunctionLikeDeclaration): boolean {
    if (this.reading.has(fn)) return false;
    this.reading.add(fn);
    const carried = returnsOf(fn).some((r) => this.carries(r));
    this.reading.delete(fn);
    return carried;
  }

  private callCarries(call: ts.CallExpression): boolean {
    const callee = unwrap(call.expression);
    if (givesOnlyAnAnswer(callee)) return false;
    if (ts.isIdentifier(callee)) {
      const helper = this.helpers.get(callee.text);
      return helper ? this.returnCarries(helper) : this.names.has(callee.text) || call.arguments.some((a) => this.carries(a));
    }
    if (!ts.isPropertyAccessExpression(callee)) return this.carries(callee) || call.arguments.some((a) => this.carries(a));
    const method = callee.name.text;
    if (CHOOSING_METHODS.has(method) && call.arguments.length === 1) return this.carries(callee.expression);
    // Each item made into something else: what the callback gives is what the list holds (`ids.map((_, i) => `$${i + 1}`)`)
    const callback = method === 'map' || method === 'flatMap' ? call.arguments[0] && this.callback(call.arguments[0]) : undefined;
    if (callback) return this.returnCarries(callback);
    return this.carries(callee.expression) || call.arguments.some((a) => this.carries(a));
  }
}

const isAssignment = (operator: ts.SyntaxKind): boolean => operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment;

/** The name a value is reached from, whatever is read or called on the way (`parts` in `parts[0].x`). */
const rootOf = (e: ts.Expression): string | undefined => {
  let x = unwrap(e);
  while (ts.isElementAccessExpression(x) || ts.isPropertyAccessExpression(x) || ts.isCallExpression(x)) x = unwrap(x.expression);
  return rootIdentifier(x);
};

/** Whether a call gives a number, a flag or a position: nothing of what it is asked about. */
function givesOnlyAnAnswer(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return ASKS.has(callee.text);
  return ts.isPropertyAccessExpression(callee) && (ASKING_METHODS.has(callee.name.text) || rootOf(callee) === 'Math' || (rootOf(callee) === 'Number' && ts.isIdentifier(callee.expression)));
}

const isNothing = (e: ts.Expression): boolean => e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined') || ts.isVoidExpression(e);

/** The values a return can give: both branches of a choice, none for `null` and `undefined`. */
function valuesOf(e: ts.Expression): ts.Expression[] {
  const x = unwrap(e);
  if (ts.isConditionalExpression(x)) return [...valuesOf(x.whenTrue), ...valuesOf(x.whenFalse)];
  return isNothing(x) ? [] : [x];
}

/** Whether a value can be text: not a number, a flag, a component's markup, a function or an instance. */
const canBeText = (x: ts.Expression): boolean => !(ts.isNumericLiteral(x) || x.kind === ts.SyntaxKind.TrueKeyword || x.kind === ts.SyntaxKind.FalseKeyword
  || ts.isPrefixUnaryExpression(x) || ts.isNewExpression(x) || isCallback(x) || ts.isClassExpression(x)
  || ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)
  || (ts.isBinaryExpression(x) && FLAG_OPERATORS.has(x.operatorToken.kind)) || (ts.isCallExpression(x) && givesOnlyAnAnswer(unwrap(x.expression))));

/** What an object or a list written in place holds, by name or position; a part whose name is not written, or that is spread in, may replace any written before it. */
function partsOf(value: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression): Map<string, ts.Node | undefined> {
  const parts = new Map<string, ts.Node | undefined>();
  const unknown = (): void => { for (const name of parts.keys()) parts.set(name, undefined); };
  if (ts.isArrayLiteralExpression(value)) {
    const spread = value.elements.findIndex(ts.isSpreadElement);
    value.elements.slice(0, spread < 0 ? undefined : spread).forEach((e, i) => parts.set(String(i), e));
    return parts;
  }
  for (const p of value.properties) {
    if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) unknown();
    else if (ts.isPropertyAssignment(p)) parts.set(p.name.text, p.initializer);
    else if (ts.isShorthandPropertyAssignment(p)) parts.set(p.name.text, p.name);
    else parts.set(p.name.text, undefined);
  }
  return parts;
}

const isWrittenInParts = (x: ts.Expression): x is ts.ObjectLiteralExpression | ts.ArrayLiteralExpression => ts.isObjectLiteralExpression(x) || ts.isArrayLiteralExpression(x);

/**
 * What a function returns that carries nothing it was handed: the names of
 * the properties when it returns an object (the positions, a list) written in
 * place, or an empty name for the value itself. Undefined when it is handed
 * nothing, returns no text, or nothing it returns is shown to be its own.
 *
 * @param around - Names from around the function that hold request input.
 */
export function ownTextOf(fn: ts.FunctionLikeDeclaration, around: Iterable<string>): string[] | undefined {
  if (!fn.body || fn.parameters.length === 0 || fn.asteriskToken) return undefined;
  const values = returnsOf(fn).flatMap(valuesOf);
  if (!values.some(canBeText)) return undefined;
  const handed = new Handed(fn, around);
  // Most functions give back something with a parameter written in it: seen before anything is followed
  if (!ownIn(values, handed)) return undefined;
  handed.follow();
  return ownIn(values, handed);
}

/** Of the values a function returns, the parts that carry nothing it was handed, in every one of them. */
function ownIn(values: readonly ts.Expression[], handed: Handed): string[] | undefined {
  if (!values.some(isWrittenInParts)) return values.some((v) => handed.carries(v)) ? undefined : [WHOLE];
  const own = new Map<string, boolean>();
  for (const value of values) {
    if (!isWrittenInParts(value)) return undefined;
    for (const [name, part] of partsOf(value)) own.set(name, (own.get(name) ?? true) && part !== undefined && !handed.carries(part));
  }
  const names = [...own].filter(([, its]) => its).map(([name]) => name);
  return names.length > 0 ? names : undefined;
}
