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
import type { CallFact, FactLocation, ImportFact, PerformanceFact, RequestHookFact, SymbolFact } from '@recurrsive/core';
import { declarationOf, unwrap } from './ts-syntax.js';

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
    // A handler wrapped by a helper (`asyncHandler(async (req, res) => …)`) is the function the helper is given
    while (h && (ts.isParenthesizedExpression(h) || ts.isAsExpression(h) || ts.isCallExpression(h))) {
      h = ts.isCallExpression(h) ? [...h.arguments].reverse().find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a) || ts.isIdentifier(a)) : h.expression;
    }
    if (!h) return;
    if (ts.isArrowFunction(h) || ts.isFunctionExpression(h)) this.handlers.set(h, entry);
    else if (ts.isIdentifier(h) || ts.isPropertyAccessExpression(h)) {
      const ref = calleeRef(h);
      if (ref) entry.handler = ref;
    }
  }

  /**
   * A function is entered under the qualified name `q`: the function the call
   * graph counts its calls for. Its own when it has a name or answers a route,
   * else the enclosing one's (a callback runs as part of, or after, what
   * hands it over).
   */
  entered(node: ts.Node, q: string, named: boolean, enclosing: string): string {
    const route = this.handlers.get(node);
    if (route) route.handler = `${this.path}#${q}`;
    return named || route ? q : enclosing;
  }

  /** A call or a `new`: the edges it makes, and whether it holds the thread. */
  call(node: ts.CallExpression | ts.NewExpression, scope: CallScope): void {
    this.edge(calleeRef(node.expression), ts.isNewExpression(node) ? 'new' : 'call', node, scope);
    for (const passed of handedOver(node)) this.edge(passed.to, 'reference', passed.node, scope);
    // At a module's top level, a call runs once, at load
    if (!ts.isCallExpression(node) || scope.name === '<module>') return;
    const api = blockingApi(node.expression, this.boundTo) ?? databaseBatch(node, this.boundTo);
    if (!api) return;
    this.out.performance.push({
      kind: 'blocking_call', detail: api, loc: this.loc(node), enclosingSymbol: scope.name, inAsync: scope.async, runsIn: scope.graphNode,
      ...(runsOnce(node, scope.node) ? { once: true } : {}),
    });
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
  }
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

/**
 * Whether a call runs once per process, at first use, whoever calls it: it
 * makes the value of `x ??= …` or `x ||= …`; it is in a branch taken while a
 * name is not yet set, which the branch sets (`if (!ready) { …; ready = true
 * }`); or its function returns what it keeps before reaching it (`if (held)
 * return held;`, `if (this.db) return this.db;`, `if (x !== undefined)
 * return x;`).
 */
export function runsOnce(call: ts.Node, fn: ts.Node | undefined): boolean {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    const op = ts.isBinaryExpression(p) ? p.operatorToken.kind : undefined;
    if (ts.isBinaryExpression(p) && p.right === n && (op === ts.SyntaxKind.QuestionQuestionEqualsToken || op === ts.SyntaxKind.BarBarEqualsToken)) return true;
    if (ts.isIfStatement(p) && p.thenStatement === n && setsWhatIsUnset(p)) return true;
  }
  const body = fn && (ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn) || ts.isGetAccessorDeclaration(fn)) && fn.body && ts.isBlock(fn.body) ? fn.body : undefined;
  if (!body) return false;
  for (const st of body.statements) {
    if (st.end > call.getStart()) break;
    if (ts.isIfStatement(st) && returnsWhatItChecks(st)) return true;
  }
  return false;
}

/** `if (!x) { …; x = … }` and its forms (`x === undefined`, `x == null`): the branch runs while the name is unset, and sets it. */
function setsWhatIsUnset(st: ts.IfStatement): boolean {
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
  const then = st.thenStatement;
  const ret = ts.isReturnStatement(then) ? then : ts.isBlock(then) && then.statements.length === 1 && ts.isReturnStatement(then.statements[0]!) ? then.statements[0] : undefined;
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
 */
export function callsWorthResolving(calls: CallFact[], symbols: readonly SymbolFact[], imports: readonly ImportFact[]): CallFact[] {
  const declared = new Set(symbols.filter((s) => s.kind === 'function' || s.kind === 'method' || s.kind === 'class').map((s) => s.name));
  const bound = new Map<string, ImportFact['kind']>();
  for (const imp of imports) {
    if (imp.typeOnly) continue;
    for (const local of Object.keys(imp.bindings ?? {})) bound.set(local, imp.kind);
  }
  return calls.filter(({ to }) => {
    if (to.includes('#')) return true;
    const parts = to.split('.');
    const last = parts[parts.length - 1]!;
    // A bare name: a function of the file, or one imported from outside the runtime (globals and parameters are neither)
    if (parts.length === 1) return declared.has(to) || (bound.has(to) && bound.get(to) !== 'builtin');
    const root = parts[0]!;
    if (root === 'this') return true;
    if (root === '') return !COMMON_METHODS.has(last);
    const kind = bound.get(root);
    if (kind !== undefined) return kind !== 'builtin';
    return !COMMON_METHODS.has(last);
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

/**
 * Database drivers that run every statement on the caller's thread: a query
 * returns only once the database is done. One statement is the price of the
 * driver; a batch of writes holds the thread for as long as the batch takes.
 */
const SYNC_DRIVERS = new Set(['better-sqlite3', 'node:sqlite']);

/**
 * The batch a call writes through a synchronous database driver, when it is
 * one: a statement run or executed for each item of a collection, or a
 * transaction (`db.transaction(…)`, better-sqlite3's, run on the caller's
 * thread) whose function does that, which the transaction then stands for.
 * A statement or a transaction of a few writes is the driver's normal cost,
 * not a batch. What a handle or a statement is comes from where it is
 * declared ({@link driverOf}).
 */
export function databaseBatch(call: ts.CallExpression, boundTo: (name: string) => string | undefined): string | undefined {
  const callee = unwrap(call.expression);
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.name.text;
  if (method !== 'transaction' && !WRITES.has(method)) return undefined;
  const driver = driverOf(callee.expression, boundTo);
  if (!driver) return undefined;
  if (method === 'transaction') return writesInALoop(call, boundTo) ? `${driver} transaction of writes in a loop` : undefined;
  return enclosingBatch(call) === 'loop' ? `${driver} ${method} in a loop` : undefined;
}

/** What runs a statement: `stmt.run(…)`, `db.exec(…)`. */
const WRITES = new Set(['run', 'exec']);

/** Whether a transaction's function runs or executes a statement of a synchronous driver for each item of a collection. */
function writesInALoop(transaction: ts.CallExpression, boundTo: (name: string) => string | undefined): boolean {
  const fn = transaction.arguments[0] ? unwrap(transaction.arguments[0]) : undefined;
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return false;
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const callee = unwrap(node.expression);
      if (ts.isPropertyAccessExpression(callee) && WRITES.has(callee.name.text) && loopWithin(node, fn) && driverOf(callee.expression, boundTo)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn, visit);
  return found;
}

/** Whether a call runs once per item of a collection within a function: in a loop's body, or in a callback of `forEach`, `map`… */
function loopWithin(call: ts.Node, fn: ts.Node): boolean {
  for (let n: ts.Node = call; n.parent && n !== fn; n = n.parent) {
    const p = n.parent;
    const header = (ts.isForStatement(p) && n === p.initializer) || ((ts.isForOfStatement(p) || ts.isForInStatement(p)) && (n === p.initializer || n === p.expression));
    if ((ts.isForStatement(p) || ts.isForOfStatement(p) || ts.isForInStatement(p) || ts.isWhileStatement(p) || ts.isDoStatement(p)) && !header) return true;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && EACH.has(p.expression.name.text)) return true;
  }
  return false;
}

/**
 * What surrounds a call within its function: a database transaction's
 * function (which stands for the batch), a loop over a collection, or
 * neither. A function written in place inside another runs as part of it;
 * a named one is the end.
 */
function enclosingBatch(call: ts.Node): 'loop' | 'transaction' | undefined {
  let loop = false;
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    // A loop's header runs once; its body (and a while's condition) once per item
    const header = (ts.isForStatement(p) && n === p.initializer) || ((ts.isForOfStatement(p) || ts.isForInStatement(p)) && (n === p.initializer || n === p.expression));
    if ((ts.isForStatement(p) || ts.isForOfStatement(p) || ts.isForInStatement(p) || ts.isWhileStatement(p) || ts.isDoStatement(p)) && !header) loop = true;
    if (!ts.isFunctionLike(n)) continue;
    if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && p.expression.name.text === 'transaction') return 'transaction';
    if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && EACH.has(p.expression.name.text)) loop = true;
    else if (!(ts.isArrowFunction(n) || ts.isFunctionExpression(n)) || !ts.isCallExpression(p)) break;
  }
  return loop ? 'loop' : undefined;
}

/** Methods that run a function once for each item of a collection. */
const EACH = new Set(['forEach', 'map', 'flatMap', 'filter', 'reduce', 'some', 'every']);

/**
 * The synchronous driver a value is a handle or a statement of: made by the
 * driver (`new Database(…)`, `new DatabaseSync(…)`), declared as one of its
 * types (`db: Database.Database`, a field `private db: Database | null`, what
 * a function or method of the file says it returns), prepared from a handle
 * (`db.prepare(…)`), or held by a name or field whose declaration says so.
 * Each name is read through its own binding where it is written.
 */
function driverOf(value: ts.Expression, boundTo: (name: string) => string | undefined, depth = 0): string | undefined {
  if (depth > 6) return undefined;
  const e = unwrap(value);
  const driver = (name: string | undefined): string | undefined => {
    const module = name === undefined ? undefined : boundTo(name);
    return module !== undefined && SYNC_DRIVERS.has(module.startsWith('node:') ? module : packageOf(module)) ? module : undefined;
  };
  if (ts.isNewExpression(e)) return ts.isIdentifier(e.expression) ? driver(e.expression.text) : undefined;
  if (ts.isCallExpression(e)) {
    const callee = unwrap(e.expression);
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'prepare') return driverOf(callee.expression, boundTo, depth + 1);
    if (ts.isIdentifier(callee) && driver(callee.text)) return driver(callee.text); // `Database(…)` without `new`
    const returned = declaredReturn(callee);
    return returned ? driver(typeName(returned)) : undefined;
  }
  if (ts.isIdentifier(e)) {
    const binding = declarationOf(e);
    if (!binding || !(ts.isVariableDeclaration(binding) || ts.isParameter(binding))) return undefined;
    if (binding.type) return driver(typeName(binding.type));
    return binding.initializer ? driverOf(binding.initializer, boundTo, depth + 1) : undefined;
  }
  if (ts.isPropertyAccessExpression(e) && e.expression.kind === ts.SyntaxKind.ThisKeyword) {
    const field = fieldOf(e);
    if (!field) return undefined;
    if (field.type) return driver(typeName(field.type));
    return field.initializer ? driverOf(field.initializer, boundTo, depth + 1) : undefined;
  }
  return undefined;
}

/** The return type a function or method of the file declares, for the callee a call names (`openDb`, `this.getDb`). */
function declaredReturn(callee: ts.Expression): ts.TypeNode | undefined {
  if (ts.isPropertyAccessExpression(callee) && callee.expression.kind === ts.SyntaxKind.ThisKeyword) {
    const member = classOf(callee)?.members.find((m) => ts.isMethodDeclaration(m) && ts.isIdentifier(m.name) && m.name.text === callee.name.text);
    return member && ts.isMethodDeclaration(member) ? member.type : undefined;
  }
  if (!ts.isIdentifier(callee)) return undefined;
  const binding = declarationOf(callee);
  if (binding && ts.isFunctionDeclaration(binding)) return binding.type;
  if (binding && ts.isVariableDeclaration(binding) && binding.initializer) {
    const value = unwrap(binding.initializer);
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return value.type;
  }
  return undefined;
}

/** The class a node is written in. */
function classOf(node: ts.Node): ts.ClassLikeDeclaration | undefined {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) if (ts.isClassLike(n)) return n;
  return undefined;
}

/** The declaration of `this.name` in its class: a property, or a constructor's parameter property. */
function fieldOf(access: ts.PropertyAccessExpression): ts.PropertyDeclaration | ts.ParameterDeclaration | undefined {
  const name = access.name.text;
  const cls = classOf(access);
  if (!cls) return undefined;
  for (const m of cls.members) {
    if (ts.isPropertyDeclaration(m) && (ts.isIdentifier(m.name) || ts.isPrivateIdentifier(m.name)) && m.name.text === name) return m;
    if (ts.isConstructorDeclaration(m)) {
      const p = m.parameters.find((x) => ts.isIdentifier(x.name) && x.name.text === name && (ts.getCombinedModifierFlags(x) & ts.ModifierFlags.ParameterPropertyModifier) !== 0);
      if (p) return p;
    }
  }
  return undefined;
}

/** The package a module specifier names (`@scope/pkg/sub` → `@scope/pkg`). */
function packageOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]!;
}
