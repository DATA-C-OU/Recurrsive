/**
 * What a call says about HTTP routes: whether what it is called on is a
 * router, whether it registers a route or makes a request, and whether a
 * handler checks the body it is given.
 */

import ts from 'typescript';
import type { HttpFramework } from '@recurrsive/core';
import { frameworkOfPackage, isHttpClientPackage, packageNameOf } from './frameworks.js';
import { declarationOf, initialOf, loadedModule, moduleOf, unwrap } from './ts-syntax.js';

/** The frameworks whose application or router registers a route as `x.get(path, handler)` and runs middleware given to `x.use(…)`. */
const ROUTING: readonly HttpFramework[] = ['express', 'fastify', 'hono', 'koa'];

/**
 * The name an expression's value is made by: what it constructs or calls,
 * through the calls chained on it (`Router` in `new Router()`, `express` in
 * `express.Router()`, `Hono` in `new Hono().basePath('/api')`). Undefined when
 * nothing is constructed or called: `const app = express` keeps the function
 * itself, not an application.
 */
function madeBy(e: ts.Expression): ts.Identifier | undefined {
  let x = unwrap(e);
  let made = false;
  for (;;) {
    if (ts.isNewExpression(x) || ts.isCallExpression(x)) {
      made = true;
      x = unwrap(x.expression);
    } else if (ts.isPropertyAccessExpression(x)) x = unwrap(x.expression);
    else break;
  }
  return made && ts.isIdentifier(x) ? x : undefined;
}

/** The module something is made of where it is loaded (`require('express').Router()`, `require('koa-router')()`). */
function madeOfLoaded(e: ts.Expression): string | undefined {
  let made = false;
  for (let x = unwrap(e); ts.isNewExpression(x) || ts.isCallExpression(x) || ts.isPropertyAccessExpression(x); x = unwrap(x.expression)) {
    const loaded = ts.isCallExpression(x) ? loadedModule(x) : undefined;
    if (loaded !== undefined) return made ? loaded : undefined;
    made ||= !ts.isPropertyAccessExpression(x);
  }
  return undefined;
}

/** How many names a value is followed through to what made it (`const r = router`, `const router = app.route('/x')`). */
const MAX_NAMES_FOLLOWED = 8;

/**
 * The module whose export made an expression's value: `express` for
 * `express()`, `express.Router()` and `new Hono().basePath('/api')`'s
 * `hono`, read where the value is written or through the variables it is
 * kept under, and through what is chained on a variable (`app.get(…)`
 * gives the application back, so what is chained on it is called on what
 * made `app`). Undefined when nothing shows it: a parameter, a name
 * imported from another file of the project, a global.
 */
export function makerModule(e: ts.Expression, followed = 0): string | undefined {
  if (followed > MAX_NAMES_FOLLOWED) return undefined;
  const value = unwrap(e);
  const root = ts.isIdentifier(value) ? value : madeBy(value);
  const binding = root && declarationOf(root);
  if (!binding) return madeOfLoaded(value);
  const loaded = moduleOf(binding);
  // A name bound to a module's export makes something only when it is called or constructed
  if (loaded !== undefined) return root === value ? undefined : loaded;
  const made = ts.isVariableDeclaration(binding) ? initialOf(binding) : undefined;
  return made && makerModule(made, followed + 1);
}

/**
 * The framework whose router or application a method is called on, read
 * through the binding of the name where it is written: a variable set to what
 * a framework's package makes (`new Router()` of `@koa/router`, `express()`,
 * `express.Router()`, `new Hono()`, `Fastify()`), whatever the variable is
 * called, and what is called on such a value where it is made
 * (`new Hono().get(…).post(…)`). Undefined when the binding does not show it
 * (a parameter, a name imported from another file of the project, a global):
 * what it is called is then all there is to go by.
 */
export function routerFramework(receiver: ts.Expression): HttpFramework | undefined {
  const spec = makerModule(receiver);
  const framework = spec === undefined ? undefined : frameworkOfPackage(packageNameOf(spec));
  return ROUTING.find((f) => f === framework);
}

/** Whether what a framework's router is made by makes one to be mounted (`express.Router()`, `new Router()`), not an application. */
const MADE_TO_MOUNT = /(^|\.)Router$/;

/**
 * Whether a router answers requests by itself, as an application does; one
 * that is made to be mounted, or handed to a function, answers only where
 * something mounts it. What nothing shows the making of is taken to need it.
 */
export function answersByItself(receiver: ts.Expression, followed = 0): boolean {
  const value = unwrap(receiver);
  if (followed > MAX_NAMES_FOLLOWED) return false;
  if (ts.isIdentifier(value)) {
    const binding = declarationOf(value);
    // A parameter is what it is given, or what it is when it is given nothing (`(app = new Koa()) => …`)
    const made = binding && (ts.isVariableDeclaration(binding) || ts.isParameter(binding)) ? initialOf(binding) : undefined;
    return made !== undefined && answersByItself(made, followed + 1);
  }
  if (routerFramework(value) === undefined) return false;
  let made = value;
  for (;;) {
    if ((ts.isCallExpression(made) || ts.isNewExpression(made)) && MADE_TO_MOUNT.test(made.expression.getText())) return false;
    if (ts.isCallExpression(made) || ts.isNewExpression(made) || ts.isPropertyAccessExpression(made)) made = unwrap(made.expression);
    else break;
  }
  // What is chained on a variable's value is called on what made that
  const binding = ts.isIdentifier(made) ? declarationOf(made) : undefined;
  return !binding || moduleOf(binding) !== undefined || answersByItself(made, followed + 1);
}

/**
 * Whether what a method is called on was made by a package that sends
 * requests (`axios.create(…)`, `ky.extend(…)`, `got.extend(…)`): then
 * `api.post('/events', event)` asks another server, whatever the variable is
 * called and whether or not its answer is awaited where it stands.
 */
export function isHttpClient(receiver: ts.Expression): boolean {
  const spec = makerModule(receiver);
  return spec !== undefined && isHttpClientPackage(packageNameOf(spec));
}

/**
 * The path a chain of handlers is registered under: `/books` for what is
 * called on `router.route('/books')` and on the calls chained after it
 * (`.get(list).post(create)`), with the router. Undefined when the chain
 * does not start at such a call.
 */
export function routedPath(receiver: ts.Expression): { path: string; router: ts.Expression } | undefined {
  let at = unwrap(receiver);
  for (;;) {
    if (!ts.isCallExpression(at) || !ts.isPropertyAccessExpression(at.expression)) return undefined;
    const first = at.arguments[0];
    if (at.expression.name.text === 'route' && at.arguments.length === 1 && first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
      return { path: first.text, router: at.expression.expression };
    }
    at = unwrap(at.expression.expression);
  }
}

/** The names a framework's package gives what makes a router or an application by, beside its default export: `Router`, `fastify`. */
const MAKES_ROUTERS = /^(\w*Router|[Ff]astify)$/;

/** Whether a call or a `new` makes a router of what a framework's package gives (`express()`, `new Hono()`, `express.Router()`), and not anything else of the package's (`express.json()`). */
function makesRouter(e: ts.Expression): e is ts.CallExpression | ts.NewExpression {
  if (!ts.isCallExpression(e) && !ts.isNewExpression(e)) return false;
  const maker = unwrap(e.expression);
  if (ts.isPropertyAccessExpression(maker)) return ts.isIdentifier(unwrap(maker.expression)) && MAKES_ROUTERS.test(maker.name.text) && routerFramework(e) !== undefined;
  const binding = ts.isIdentifier(maker) ? declarationOf(maker) : undefined;
  if (!binding || moduleOf(binding) === undefined || routerFramework(e) === undefined) return false;
  const given = ts.isImportSpecifier(binding) || ts.isBindingElement(binding) ? (binding.propertyName ?? binding.name).getText() : 'default';
  return ts.isNewExpression(e) || given === 'default' || MAKES_ROUTERS.test(given);
}

/** The whole of the chain a router is made in, for any part of it: `new Hono().use(check).post('/cats', add)`. Undefined for one that is called by a name. */
export function madeInPlace(e: ts.Expression): ts.Expression | undefined {
  let made = unwrap(e);
  while (!makesRouter(made)) {
    if (!ts.isCallExpression(made) && !ts.isPropertyAccessExpression(made)) return undefined;
    made = unwrap(made.expression);
  }
  let chain: ts.Expression = made;
  for (let above = chain.parent; ; above = chain.parent) {
    const goesOn = ((ts.isCallExpression(above) || ts.isPropertyAccessExpression(above)) && above.expression === chain)
      || ts.isParenthesizedExpression(above) || ts.isAsExpression(above) || ts.isSatisfiesExpression(above) || ts.isNonNullExpression(above);
    if (!goesOn) return chain;
    chain = above as ts.Expression;
  }
}

/**
 * What a route is registered on, told apart from anything else the file calls
 * by the same name: the name with the line of its binding (`app` of one
 * plugin is not `app` of the next), or, for a router made where it is used,
 * the name its chain is kept under or that of its maker. Undefined when it is
 * neither.
 */
export function routerOf(receiver: ts.Expression): { router?: string } {
  const node = unwrap(receiver);
  const chain = madeInPlace(node);
  if (chain) {
    const kept = ts.isVariableDeclaration(chain.parent) && ts.isIdentifier(chain.parent.name) ? chain.parent : undefined;
    const at = chain.getSourceFile().getLineAndCharacterOfPosition((kept ?? chain).getStart()).line + 1;
    return { router: `${kept ? kept.name.getText() : /[\w$]+/.exec(chain.getText().replace(/^\(*(new\s+)?/, ''))?.[0] ?? 'router'}@${at}` };
  }
  const path = ts.isPropertyAccessExpression(node) ? node.getText() : undefined;
  let root: ts.Expression = node;
  while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root)) root = unwrap(root.expression);
  if (!ts.isIdentifier(root)) return path ? { router: path } : {};
  const binding = declarationOf(root);
  const line = binding && binding.getSourceFile().getLineAndCharacterOfPosition(binding.getStart()).line + 1;
  return { router: `${path ?? root.text}${line ? `@${line}` : ''}` };
}

/** What a handler calls the request it is given, and what it calls the context that holds it. */
export const REQUEST: ReadonlySet<string> = new Set(['req', 'request']);
const CONTEXT = new Set(['ctx', 'c', 'context']);
/** Frameworks whose context's own `body` is the response (Koa's `ctx.body = …`, Hono's `c.body(…)`): the request's is `ctx.request.body`, `c.req.json()`. */
const CONTEXT_BODY_IS_RESPONSE: ReadonlySet<HttpFramework> = new Set(['koa', 'hono']);

/** The name a property is read from: `req` in `req.body`, `request` in `ctx.request.body`. */
const ownerName = (e: ts.Expression): string | undefined => (ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : undefined);

/**
 * Functions that read the body of the request they are handed: h3's, given
 * the request's event (Nuxt, Nitro), and the readers of an uploaded form
 * Remix and React Router give the request to.
 */
const BODY_READERS = new Set([
  'readBody', 'readValidatedBody', 'readFormData', 'readMultipartFormData', 'readRawBody',
  'parseFormData', 'parseMultipartFormData', 'unstable_parseMultipartFormData',
]);
/** What reads a request's body when called on the request, however the request is reached (`request`, `context.request`, `c.req`). */
const REQUEST_READS = ['json', 'formData', 'text'];
/** What reads it when the request is a context's own `req` (Hono's `c.req.parseBody()`, `c.req.valid('json')`). */
const CONTEXT_REQUEST_READS = ['parseBody', 'valid'];

/** Whether a node reads the request's body: `req.body`, `ctx.request.body`, `request.json()`, `context.request.formData()`, `c.req.parseBody()`, `readBody(event)`, `@Body()`. */
export function isBodyRead(n: ts.Node, framework: HttpFramework): boolean {
  if (ts.isDecorator(n)) return ts.isCallExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'Body';
  if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) return BODY_READERS.has(n.expression.text);
  if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
    const method = n.expression.name.text;
    const on = n.expression.expression;
    const owner = ownerName(on);
    if (owner === undefined || !REQUEST.has(owner)) return false;
    return REQUEST_READS.includes(method) || (ts.isPropertyAccessExpression(on) && owner === 'req' && CONTEXT_REQUEST_READS.includes(method));
  }
  if (!ts.isPropertyAccessExpression(n) || !['body', 'rawBody'].includes(n.name.text)) return false;
  // What is written or called is not read: `ctx.body = …` answers, `c.body(…)` answers
  const parent = n.parent;
  if (ts.isBinaryExpression(parent) && parent.left === n && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return false;
  if (ts.isCallExpression(parent) && parent.expression === n) return false;
  const owner = ownerName(n.expression);
  if (owner !== undefined && REQUEST.has(owner)) return true;
  return ts.isIdentifier(n.expression) && CONTEXT.has(n.expression.text) && !CONTEXT_BODY_IS_RESPONSE.has(framework);
}

/**
 * Whether code reads the body of the request it handles, in the framework it
 * is written for. Read from the syntax: a body that is assigned or called
 * answers the request, and in Koa and Hono the context's own `body` is the
 * response, so only `ctx.request.body` and `c.req.json()` read the request's.
 */
export function readsRequestBody(node: ts.Node, framework: HttpFramework): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (isBodyRead(n, framework)) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** The last thing in a list, and in the lists that end it: of handlers, the one that answers. */
export function lastOf(list: ts.ArrayLiteralExpression): ts.Expression | undefined {
  let last: ts.Expression | undefined = list;
  while (last && ts.isArrayLiteralExpression(last)) last = last.elements.length > 0 ? unwrap(last.elements[last.elements.length - 1]!) : undefined;
  return last;
}

/**
 * Whether `x.post('/path', …)` registers a route or makes a request, however
 * the receiver is named. A registration passes what handles the request: a
 * function, or a reference or a call that gives one. A client's call passes
 * data (an object, an array, a string, a number), or passes a name and has
 * its answer used as an answer is: awaited, returned, or given a `.then`. A
 * list of names is one of handlers where what it is called on is a router.
 */
export function registersRoute(call: ts.CallExpression): boolean {
  const given = unwrap(call.arguments[call.arguments.length - 1]!);
  const isList = ts.isArrayLiteralExpression(given);
  const last = isList ? lastOf(given) : given;
  if (!last) return false;
  if (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) return true;
  if (isList && !(ts.isPropertyAccessExpression(call.expression) && routerFramework(call.expression.expression) !== undefined)) return false;
  if (!ts.isIdentifier(last) && !ts.isPropertyAccessExpression(last) && !ts.isCallExpression(last)) return false;
  let whole: ts.Node = call;
  while (ts.isParenthesizedExpression(whole.parent) || ts.isAsExpression(whole.parent) || ts.isNonNullExpression(whole.parent) || ts.isSatisfiesExpression(whole.parent)) whole = whole.parent;
  const parent = whole.parent;
  if (ts.isAwaitExpression(parent) || ts.isReturnStatement(parent)) return false;
  if (ts.isArrowFunction(parent) && parent.body === whole) return false;
  return !(ts.isPropertyAccessExpression(parent) && ['then', 'catch', 'finally'].includes(parent.name.text));
}
