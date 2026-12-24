/**
 * Calls between functions as a TypeScript or JavaScript file writes them
 * (the edges of the call graph before they are resolved), and the calls that
 * hold the thread until they are done.
 *
 * What a call names is kept only when it could lead to a function of the
 * repository: a name the file declares or imports, `this.name`, a member of
 * a module the file imports, or a member of anything else whose name is not
 * one of the methods every program calls on values of the language and its
 * libraries (`push`, `then`, `send`, …), which a project's own method of the
 * same name would otherwise be taken for.
 */

import ts from 'typescript';
import { COMMON_METHODS } from '@recurrsive/core';
import type { CallFact, CarriedValue, FactLocation, HandedOnFact, ImportFact, PassedFact, PerformanceFact, RequestHookFact, SymbolFact } from '@recurrsive/core';
import { declarationOf, isCallback, unwrap } from './ts-syntax.js';

/** Fastify's hooks that run on every request (the others run at startup, on close or as routes are added). */
const PER_REQUEST_HOOKS = new Set(['onRequest', 'preParsing', 'preValidation', 'preHandler', 'preSerialization', 'onSend', 'onResponse', 'onError', 'onTimeout', 'onRequestAbort']);

/** Where the extractor stands when it meets a call: its scope's name and function, and the function the call graph counts its calls for. */
export interface CallScope {
  name: string;
  graphNode: string;
  node: ts.Node | undefined;
  async: boolean;
}

/** What a file's calls are recorded into. */
interface CallFacts {
  calls: CallFact[];
  handedOn: HandedOnFact[];
  performance: PerformanceFact[];
  requestHooks: RequestHookFact[];
  symbols: SymbolFact[];
  imports: ImportFact[];
}

/**
 * The call graph's part of a file's extraction: the calls each function
 * makes, the functions routes and request hooks run, the names that hold what
 * an import made, and the calls that hold the thread.
 */
export class CallRecorder {
  /** Route and hook handlers written in place, by their node: each learns its qualified name when its function is entered. */
  private readonly handlers = new Map<ts.Node, { handler?: string }>();
  /** What a request passes through, written in place: each step learns the name of its function when that is entered. */
  private readonly steps = new Map<ts.Node, { steps: PassedFact[]; runs: boolean }>();
  private readonly seen = new Set<string>();
  /** Names that hold what an import made, by the import's binding. */
  private readonly holders = new Map<string, Set<string>>();

  constructor(
    private readonly path: string,
    private readonly out: CallFacts,
    private readonly loc: (node: ts.Node) => FactLocation,
    /** The module a name of the file is imported or loaded from. */
    private readonly boundTo: (name: string) => string | undefined,
  ) {}

  /** The function that answers a route or a hook: written in place (named when it is entered), or the name the file calls it by. */
  handler(entry: { handler?: string }, handler: ts.Node | undefined): void {
    let h = handler;
    // A handler wrapped by a helper (`asyncHandler(async (req, res) => …)`) is the function the helper is given, and one bound to its object (`users.create.bind(users)`) is itself
    while (h && (ts.isParenthesizedExpression(h) || ts.isAsExpression(h) || ts.isCallExpression(h))) {
      if (ts.isCallExpression(h) && ts.isPropertyAccessExpression(h.expression) && h.expression.name.text === 'bind') h = h.expression.expression;
      else h = ts.isCallExpression(h) ? [...h.arguments].reverse().find((a) => isCallback(a) || ts.isIdentifier(a) || ts.isPropertyAccessExpression(a)) : h.expression;
    }
    if (!h) return;
    if (ts.isArrowFunction(h) || ts.isFunctionExpression(h)) this.handlers.set(h, entry);
    else if (ts.isIdentifier(h) || ts.isPropertyAccessExpression(h)) {
      const ref = calleeRef(h);
      if (ref) entry.handler = ref;
    }
  }

  /** A function written in place is something a request passes through: there, or, where it is only kept to be, wherever its name is given. */
  inPlace(fn: ts.ArrowFunction | ts.FunctionExpression, step: PassedFact, runs: boolean): void {
    const known = this.steps.get(fn) ?? { steps: [], runs: false };
    known.steps.push(step);
    known.runs ||= runs;
    this.steps.set(fn, known);
  }

  /** Whether a function written in place is something a request passes through: it is a symbol, however small, for whoever asks what it does. */
  isStep(fn: ts.Node): boolean {
    return this.steps.has(fn);
  }

  /**
   * A function is entered under the qualified name `q`: the function the call
   * graph counts its calls for. Its own when it has a name, answers a route
   * or runs before one, else the enclosing one's (a callback runs as part of,
   * or after, what hands it over).
   */
  entered(node: ts.Node, q: string, named: boolean, enclosing: string): string {
    const route = this.handlers.get(node);
    if (route) route.handler = `${this.path}#${q}`;
    const steps = this.steps.get(node);
    for (const step of steps?.steps ?? []) step.runs = `${this.path}#${q}`;
    // It runs on requests, as what is registered by name does: the call graph starts there
    if (steps?.runs && !named && !route) this.out.requestHooks.push({ hook: hookOf(node), handler: `${this.path}#${q}`, loc: this.loc(node) });
    return named || route || steps ? q : enclosing;
  }

  /** A call or a `new`: the edges it makes, and whether it holds the thread. */
  call(node: ts.CallExpression | ts.NewExpression, scope: CallScope): void {
    this.edge(calleeRef(node.expression), ts.isNewExpression(node) ? 'new' : 'call', node, scope);
    for (const passed of handedOver(node)) this.edge(passed.to, 'reference', passed.node, scope);
    // At a module's top level, a call runs once, at load
    if (!ts.isCallExpression(node) || scope.name === '<module>') return;
    const api = blockingApi(node.expression, this.boundTo);
    if (!api) return;
    this.out.performance.push({
      kind: 'blocking_call', detail: api, loc: this.loc(node), enclosingSymbol: scope.name, inAsync: scope.async, runsIn: scope.graphNode,
      ...(runsOnce(node, scope.node) ? { once: true } : {}),
    });
  }

  /**
   * What a call hands on of request input, or of what the function it is made
   * in was itself handed. One fact per caller, callee, argument and what it
   * carries, where it is first written; nothing from a module's top level,
   * which answers no request. An argument after a list spread over the
   * parameters is at no known place.
   */
  handsOn(node: ts.CallExpression | ts.NewExpression, scope: CallScope, carried: { of(e: ts.Node): readonly CarriedValue[] }, says: { guardsUrl(): boolean; sqlIn(e: ts.Expression): HandedOnFact['sql'] }): void {
    const { graphNode: from } = scope;
    const to = from === '<module>' || !node.arguments?.length ? undefined : calleeRef(node.expression);
    if (to === undefined) return;
    const kind = ts.isNewExpression(node) ? 'new' : 'call';
    for (const [at, argument] of node.arguments!.entries()) {
      if (ts.isSpreadElement(argument)) return;
      const carries = [...carried.of(argument)];
      if (carries.length === 0) continue;
      const key = `${from}\0${to}\0${kind}\0${at}\0${JSON.stringify(carries)}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const sql = says.sqlIn(argument);
      this.out.handedOn.push({ from, to, kind, at, carries, ...(sql !== undefined ? { sql } : {}), ...(carries.some((v) => v.leads) && says.guardsUrl() ? { guarded: true as const } : {}), loc: this.loc(node) });
    }
  }

  /** One edge per caller, callee and kind, where it is first written. Code at a module's top level runs once, at load, and is no caller. */
  private edge(to: string | undefined, kind: CallFact['kind'], node: ts.Node, scope: CallScope): void {
    const from = scope.graphNode;
    if (to === undefined || from === '<module>') return;
    const key = `${from}\0${to}\0${kind}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.calls.push({ from, to, kind, loc: this.loc(node) });
  }

  /** A declaration, a field, a parameter or an assignment: a holder, when what it keeps was made by, or is declared as, something imported. */
  kept(node: ts.Node): void {
    const kept = holdersOf(node);
    if (!kept || this.boundTo(kept.from) === undefined) return;
    const names = this.holders.get(kept.from) ?? new Set();
    for (const name of kept.names) names.add(name);
    this.holders.set(kept.from, names);
  }

  /**
   * What a server runs on requests beside its routes, registered on `recv`:
   * a not-found or error handler, a per-request hook, middleware (`use`, but
   * not Fastify's, which registers plugins).
   */
  hook(call: ts.CallExpression, recv: string, method: string, framework: string): void {
    const first = call.arguments[0] && ts.isStringLiteral(call.arguments[0]) ? call.arguments[0].text : undefined;
    let hook: string | undefined;
    if (method === 'setNotFoundHandler' || method === 'setErrorHandler') hook = `${recv}.${method}`;
    else if (method === 'addHook' && first !== undefined && PER_REQUEST_HOOKS.has(first)) hook = `${recv}.addHook('${first}')`;
    else if (method === 'use' && framework !== 'fastify') hook = `${recv}.use`;
    if (!hook) return;
    const fact: RequestHookFact = { hook, loc: this.loc(call) };
    this.handler(fact, call.arguments[call.arguments.length - 1]);
    if (fact.handler !== undefined || call.arguments.some((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))) this.out.requestHooks.push(fact);
  }

  /** The file is read: each import learns the names that hold what it made, and the calls are cut to those worth resolving. */
  finish(): void {
    for (const imp of this.out.imports) {
      const held = Object.keys(imp.bindings ?? {}).filter((local) => this.holders.has(local));
      if (held.length > 0) imp.holders = Object.fromEntries(held.map((local) => [local, [...this.holders.get(local)!].sort()]));
    }
    this.out.calls = callsWorthResolving(this.out.calls, this.out.symbols, this.out.imports);
    this.out.handedOn = callsWorthResolving(this.out.handedOn, this.out.symbols, this.out.imports);
  }
}

/** Where a function is given to run before what answers, in a few words: `app.post` for one among a route's arguments. */
function hookOf(fn: ts.Node): string {
  let at = fn.parent as ts.Node | undefined;
  while (at && !ts.isCallExpression(at) && !ts.isStatement(at)) at = at.parent;
  const ref = at && ts.isCallExpression(at) ? calleeRef(at.expression) : undefined;
  return ref?.replace(/^\./, '') ?? 'a middleware';
}

/**
 * What a call or `new` names, as {@link CallFact.to} writes it: `name`,
 * `this.name`, `a.b.name`, or `.name` when what it is called on is not a
 * plain chain of names (a call's result, an element). Undefined for what no
 * name can be read from (a function written in place, an element access).
 */
export function calleeRef(expr: ts.Expression): string | undefined {
  let e = expr;
  while (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) e = e.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (!ts.isPropertyAccessExpression(e)) return undefined;
  const chain = plainChain(e);
  return chain ?? `.${e.name.text}`;
}

/** `a.b.c` or `this.a.c` for a chain of names, undefined when any link is something else. */
function plainChain(e: ts.Expression): string | undefined {
  if (ts.isIdentifier(e)) return e.text;
  if (e.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  if (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) return plainChain(e.expression);
  if (!ts.isPropertyAccessExpression(e)) return undefined;
  const left = plainChain(e.expression);
  return left === undefined ? undefined : `${left}.${e.name.text}`;
}

/**
 * Names that hold a value of something a module gives, and the name that
 * module's thing is known by in the file: from the declared type (`client:
 * Anthropic`, `private readonly store: Store`, a parameter `db: Database`) or
 * from how the value is made (`new Anthropic()`, `createClient()`, either
 * side of `??`, `||` or `?:`). A field is `this.name`; a constructor's
 * parameter property is both its name and `this.name`.
 */
export function holdersOf(node: ts.Node): { names: string[]; from: string } | undefined {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) return held([node.name.text], node.type, node.initializer);
  if (ts.isPropertyDeclaration(node) && (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))) return held([`this.${node.name.text}`], node.type, node.initializer);
  if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
    const property = ts.isConstructorDeclaration(node.parent) && (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.ParameterPropertyModifier) !== 0;
    return held(property ? [node.name.text, `this.${node.name.text}`] : [node.name.text], node.type, node.initializer);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const left = node.left;
    if (ts.isIdentifier(left)) return held([left.text], undefined, node.right);
    if (ts.isPropertyAccessExpression(left) && left.expression.kind === ts.SyntaxKind.ThisKeyword) return held([`this.${left.name.text}`], undefined, node.right);
  }
  return undefined;
}

function held(names: string[], type: ts.TypeNode | undefined, value: ts.Expression | undefined): { names: string[]; from: string } | undefined {
  const from = (type && typeName(type)) ?? (value && madeFrom(value));
  return from ? { names, from } : undefined;
}

/** The first name of a declared type that names a thing (`Store`, `ts.Program` → `ts`, `Store | undefined` → `Store`). */
function typeName(type: ts.TypeNode): string | undefined {
  if (ts.isUnionTypeNode(type)) {
    for (const member of type.types) {
      const name = typeName(member);
      if (name) return name;
    }
    return undefined;
  }
  if (!ts.isTypeReferenceNode(type)) return undefined;
  let name: ts.EntityName = type.typeName;
  while (ts.isQualifiedName(name)) name = name.left;
  return name.text;
}

/** The name a value is made from: the class of a `new` or the function called (its chain's first name), looking through `await`, `??`, `||` and `?:`. */
function madeFrom(value: ts.Expression): string | undefined {
  let e = value;
  while (ts.isAwaitExpression(e) || ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    return madeFrom(e.right) ?? madeFrom(e.left);
  }
  if (ts.isConditionalExpression(e)) return madeFrom(e.whenTrue) ?? madeFrom(e.whenFalse);
  if (!ts.isNewExpression(e) && !ts.isCallExpression(e)) return undefined;
  let root: ts.Expression = e.expression;
  while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root) || ts.isNonNullExpression(root)) root = root.expression;
  return ts.isIdentifier(root) ? root.text : undefined;
}

/** What a library calls a function that keeps what it is handed gives: lodash's `once`, `memoize`, React's `cache`. */
const KEEPS_RESULT = /^(?:once|lazy|singleton|memoi[sz]e\w*|cached?)$/i;

/**
 * Whether a function is handed to what calls it once and keeps what it gives
 * (`export const version = once(() => hashOf(files))`): what it does is done
 * once, not for each call. A wrapper of the file's own says so by its code,
 * where every call of what it is handed runs once; another by its name.
 */
export function resultIsKept(fn: ts.ArrowFunction | ts.FunctionExpression): boolean {
  const wrapped = fn.parent;
  if (!ts.isCallExpression(wrapped)) return false;
  const { expression: callee } = wrapped;
  const declared = ts.isIdentifier(callee) ? declarationOf(callee) : undefined;
  const wrapper = declared && (ts.isVariableDeclaration(declared) ? declared.initializer && unwrap(declared.initializer) : declared);
  if (!wrapper || !(ts.isFunctionDeclaration(wrapper) || isCallback(wrapper))) {
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    return KEEPS_RESULT.test(name);
  }
  const parameter = wrapper.parameters[wrapped.arguments.indexOf(fn)]?.name;
  if (!parameter || !ts.isIdentifier(parameter) || !wrapper.body) return false;
  let kept: boolean | undefined;
  const visit = (n: ts.Node, within: ts.Node): void => {
    if (kept === false) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === parameter.text) kept = runsOnce(n, within);
    ts.forEachChild(n, (child) => visit(child, ts.isFunctionLike(n) ? n : within));
  };
  visit(wrapper.body, wrapper);
  return kept === true;
}

/**
 * Whether a call runs once per process, at first use, whoever calls it: it
 * makes the value of `x ??= …` or `x ||= …`; it is in a branch taken while a
 * name is not yet set, which the branch sets (`if (!ready) { …; ready = true
 * }`); or its function returns what it keeps before reaching it (`if (held)
 * return held;`, `if (this.db) return this.db;`, `if (x !== undefined)
 * return x;`), or returns while a flag is set that it sets itself and never
 * clears (`if (this.loaded) return; …; this.loaded = true`). A guard the
 * function clears again (`busy = false`) keeps out a second caller while it
 * runs, not the next one: what it guards runs every time.
 */
export function runsOnce(call: ts.Node, fn: ts.Node | undefined): boolean {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    const op = ts.isBinaryExpression(p) ? p.operatorToken.kind : undefined;
    if (ts.isBinaryExpression(p) && p.right === n && (op === ts.SyntaxKind.QuestionQuestionEqualsToken || op === ts.SyntaxKind.BarBarEqualsToken)) return true;
    if (ts.isIfStatement(p) && p.thenStatement === n && setsWhatIsUnset(p)) return true;
  }
  const body = fn && (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn) || ts.isGetAccessorDeclaration(fn)) && fn.body && ts.isBlock(fn.body) ? fn.body : undefined;
  return body !== undefined && onceFrom(body) <= call.getStart();
}

/**
 * Where in a function's body everything after runs once: the end of its
 * first early return that says so, and nowhere (`Infinity`) when it has
 * none. Read once per body, however many calls ask.
 */
const onceFromOf = new WeakMap<ts.Block, number>();
function onceFrom(body: ts.Block): number {
  let from = onceFromOf.get(body);
  if (from !== undefined) return from;
  from = Infinity;
  for (const st of body.statements) {
    if (!ts.isIfStatement(st) || !(returnsWhatItChecks(st) || returnsWhileItsFlagIsSet(st, body))) continue;
    from = st.end;
    break;
  }
  onceFromOf.set(body, from);
  return from;
}

/** The statement a branch is when it only returns: `return …;` or `{ return …; }`. */
function onlyReturn(then: ts.Statement): ts.ReturnStatement | undefined {
  if (ts.isReturnStatement(then)) return then;
  return ts.isBlock(then) && then.statements.length === 1 && ts.isReturnStatement(then.statements[0]!) ? then.statements[0] : undefined;
}

/** What a flag is cleared with: `false`, `null`, `undefined`, `0`, `''`. */
function clears(e: ts.Expression): boolean {
  return e.kind === ts.SyntaxKind.FalseKeyword || e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined')
    || (ts.isNumericLiteral(e) && Number(e.text) === 0) || (ts.isStringLiteralLike(e) && e.text === '') || ts.isVoidExpression(e);
}

/** What a function's body assigns, name by name: whether something sets it, and whether something clears it. Read once per body. */
const assignedOf = new WeakMap<ts.Block, Map<string, { sets: boolean; cleared: boolean }>>();
function assignedIn(body: ts.Block): Map<string, { sets: boolean; cleared: boolean }> {
  let assigned = assignedOf.get(body);
  if (assigned) return assigned;
  assigned = new Map();
  const names = assigned;
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionLike(n)) return;
    const name = ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken ? plainChain(n.left) : undefined;
    if (name !== undefined && ts.isBinaryExpression(n)) {
      const said = names.get(name) ?? { sets: false, cleared: false };
      if (clears(n.right)) said.cleared = true;
      else said.sets = true;
      names.set(name, said);
    }
    ts.forEachChild(n, visit);
  };
  visit(body);
  assignedOf.set(body, assigned);
  return assigned;
}

/** `if (done) return;` in a function that sets `done` and never clears it: once it has run, it returns before anything after. */
function returnsWhileItsFlagIsSet(st: ts.IfStatement, body: ts.Block): boolean {
  const flag = onlyReturn(st.thenStatement) && plainChain(st.expression);
  if (!flag) return false;
  const said = assignedIn(body).get(flag);
  return said !== undefined && said.sets && !said.cleared;
}

/** `if (!x) { …; x = … }` and its forms (`x === undefined`, `x == null`): the branch runs while the name is unset, and sets it. Read once per statement. */
const setsUnsetOf = new WeakMap<ts.IfStatement, boolean>();
function setsWhatIsUnset(st: ts.IfStatement): boolean {
  let sets = setsUnsetOf.get(st);
  if (sets === undefined) {
    sets = readsAsSetWhenUnset(st);
    setsUnsetOf.set(st, sets);
  }
  return sets;
}

function readsAsSetWhenUnset(st: ts.IfStatement): boolean {
  const cond = st.expression;
  let unset: string | undefined;
  if (ts.isPrefixUnaryExpression(cond) && cond.operator === ts.SyntaxKind.ExclamationToken) unset = plainChain(cond.operand);
  else if (ts.isBinaryExpression(cond) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(cond.operatorToken.kind)
    && (cond.right.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(cond.right) && cond.right.text === 'undefined'))) unset = plainChain(cond.left);
  if (unset === undefined) return false;
  let sets = false;
  const visit = (n: ts.Node): void => {
    if (sets || ts.isFunctionLike(n)) return;
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && plainChain(n.left) === unset) sets = true;
    else ts.forEachChild(n, visit);
  };
  visit(st.thenStatement);
  return sets;
}

/** `if (x) return x;` and its forms: the branch returns the very name the condition found set. */
function returnsWhatItChecks(st: ts.IfStatement): boolean {
  const ret = onlyReturn(st.thenStatement);
  if (!ret?.expression) return false;
  let cond = st.expression;
  if (ts.isBinaryExpression(cond) && [ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(cond.operatorToken.kind)
    && (cond.right.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(cond.right) && cond.right.text === 'undefined'))) cond = cond.left;
  const checked = plainChain(cond);
  return checked !== undefined && checked === plainChain(ret.expression);
}

/** The functions a call hands over by name to be called (`items.map(format)`, `app.get('/x', this.list)`). */
export function handedOver(call: ts.CallExpression | ts.NewExpression): Array<{ to: string; node: ts.Node }> {
  const out: Array<{ to: string; node: ts.Node }> = [];
  for (const arg of call.arguments ?? []) {
    if (ts.isIdentifier(arg)) out.push({ to: arg.text, node: arg });
    else if (ts.isPropertyAccessExpression(arg) && arg.expression.kind === ts.SyntaxKind.ThisKeyword) out.push({ to: `this.${arg.name.text}`, node: arg });
  }
  return out;
}

/**
 * The calls of a file worth resolving: those that could lead to a function
 * of the repository (see the module's comment). Calls into a module of the
 * runtime (`fs.readFile`, `path.join`) never do.
 *
 * @param common - The methods every program of the language calls on its values.
 */
export function callsWorthResolving<C extends { to: string }>(calls: readonly C[], symbols: readonly SymbolFact[], imports: readonly ImportFact[], common = COMMON_METHODS): C[] {
  const declared = new Set(symbols.filter((s) => s.kind === 'function' || s.kind === 'method' || s.kind === 'class').map((s) => s.name));
  const bound = new Map<string, ImportFact['kind']>();
  for (const imp of imports) {
    if (imp.typeOnly) continue;
    for (const local of Object.keys(imp.bindings ?? {})) bound.set(local, imp.kind);
  }
  // What a name holds is known: a common method's name is then its class's own (`service.search(term)`)
  const holding = new Set([
    ...imports.flatMap((imp) => (imp.kind === 'builtin' ? [] : Object.values(imp.holders ?? {}).flat())),
  ]);
  return calls.filter(({ to }) => {
    if (to.includes('#')) return true;
    const parts = to.split('.');
    const last = parts[parts.length - 1]!;
    // A bare name: a function of the file, or one imported from outside the runtime (globals and parameters are neither)
    if (parts.length === 1) return declared.has(to) || (bound.has(to) && bound.get(to) !== 'builtin');
    const root = parts[0]!;
    if (root === 'this') return true;
    if (root === '') return !common.has(last);
    const kind = bound.get(root);
    if (kind !== undefined) return kind !== 'builtin';
    if (holding.has(root)) return true;
    return !common.has(last);
  });
}

/**
 * Library calls that hold the thread until they are done, by the package
 * they come from: the parse and compile entry points of compilers and
 * parsers, and spreadsheet readers. Any function a library or the runtime
 * names with a `Sync` ending holds it too (Node's naming of the synchronous
 * form of an API: `readFileSync`, `execSync`, `scryptSync`, `gzipSync`,
 * `transformSync`).
 */
const HEAVY_CALLS: Record<string, ReadonlySet<string>> = {
  typescript: new Set(['createProgram', 'createSourceFile', 'transpileModule', 'transpile', 'createLanguageService']),
  '@babel/parser': new Set(['parse', 'parseExpression']),
  '@babel/core': new Set(['parse']),
  acorn: new Set(['parse']),
  esprima: new Set(['parse', 'parseScript', 'parseModule']),
  xlsx: new Set(['read', 'readFile', 'write', 'writeFile']),
};

/** Packages that draw a page: what they name with a `Sync` ending (`flushSync`) renders in a browser, it reads and waits for nothing. */
const UI_PACKAGES = new Set(['react', 'react-dom', 'preact', 'solid-js', 'vue', 'svelte']);

/**
 * The API a call holds the thread with, when it is one: a function with a
 * `Sync` ending (or `sync`, `glob.sync`) of the runtime or of a package, or a
 * heavy call of a package listed in {@link HEAVY_CALLS}. `boundTo` says which
 * module the file imported a name from.
 */
export function blockingApi(callee: ts.Expression, boundTo: (name: string) => string | undefined): string | undefined {
  let e = callee;
  while (ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) e = e.expression;
  let name: string;
  let root: ts.Expression;
  if (ts.isIdentifier(e)) {
    name = e.text;
    root = e;
  } else if (ts.isPropertyAccessExpression(e)) {
    name = e.name.text;
    root = e.expression;
    while (ts.isPropertyAccessExpression(root)) root = root.expression;
  } else {
    return undefined;
  }
  // `require('fs').readFileSync(…)`
  const required = ts.isCallExpression(root) && ts.isIdentifier(root.expression) && root.expression.text === 'require'
    && root.arguments[0] && ts.isStringLiteral(root.arguments[0]) ? root.arguments[0].text : undefined;
  const module = required ?? (ts.isIdentifier(root) ? boundTo(root.text) : undefined);
  if (module === undefined || module.startsWith('.')) return undefined;
  const bare = module.replace(/^node:/, '');
  if (UI_PACKAGES.has(packageOf(bare))) return undefined;
  if (/^[a-z][A-Za-z0-9]*Sync$/.test(name) || (name === 'sync' && e !== root)) return name;
  return HEAVY_CALLS[packageOf(bare)]?.has(name) ? name : undefined;
}

/** The package a module specifier names (`@scope/pkg/sub` → `@scope/pkg`). */
function packageOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}
