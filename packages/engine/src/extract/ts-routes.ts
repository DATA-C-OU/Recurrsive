/**
 * What a call says about HTTP routes: whether what it is called on is a
 * router, whether it registers a route or makes a request, and whether a
 * handler checks the body it is given.
 */

import ts from 'typescript';
import type { HttpFramework } from '@recurrsive/core';
import { frameworkOfPackage, packageNameOf } from './frameworks.js';
import { declarationOf, moduleOf, unwrap } from './ts-syntax.js';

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

/**
 * The framework whose router or application a method is called on, read
 * through the binding of the name where it is written: a variable set to what
 * a framework's package makes (`new Router()` of `@koa/router`, `express()`,
 * `express.Router()`, `new Hono()`, `Fastify()`), whatever the variable is
 * called. Undefined when the binding does not show it (a parameter, a name
 * imported from another file of the project, a global): what it is called is
 * then all there is to go by.
 */
export function routerFramework(receiver: ts.Expression): HttpFramework | undefined {
  const name = unwrap(receiver);
  const binding = ts.isIdentifier(name) ? declarationOf(name) : undefined;
  if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer) return undefined;
  const maker = madeBy(binding.initializer);
  const source = maker && declarationOf(maker);
  const spec = source && moduleOf(source);
  const framework = spec === undefined ? undefined : frameworkOfPackage(packageNameOf(spec));
  return ROUTING.find((f) => f === framework);
}

/**
 * What a route is registered on, told apart from anything else the file calls
 * by the same name: the name with the line of its binding (`app` of one
 * plugin is not `app` of the next). Undefined when it is not a name.
 */
export function routerOf(receiver: ts.Expression): { router?: string } {
  const node = unwrap(receiver);
  const path = ts.isPropertyAccessExpression(node) ? node.getText() : undefined;
  let root: ts.Expression = node;
  while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root)) root = unwrap(root.expression);
  if (!ts.isIdentifier(root)) return path ? { router: path } : {};
  const binding = declarationOf(root);
  const line = binding && binding.getSourceFile().getLineAndCharacterOfPosition(binding.getStart()).line + 1;
  return { router: `${path ?? root.text}${line ? `@${line}` : ''}` };
}

/** What a handler calls the request it is given, and what it calls the context that holds it. */
const REQUEST = new Set(['req', 'request']);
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

/** Whether code calls a schema's own check (`schema.parse(x)`, `validateBody(x)`, h3's `readValidatedBody(event, check)`), a format's reader not counting. */
export function checksInput(code: string): boolean {
  const withoutFormats = code.replace(/\b(JSON|qs|querystring|url|URL|cookie|yaml|YAML)\.parse\s*\(/g, '(');
  return /\.(safeParse|parse|parseAsync|validate)\s*\(|\bvalidate[A-Z]\w*\s*\(|(?<![A-Za-z0-9])assert[A-Z]\w*\s*\(|\breadValidatedBody\s*\(/.test(withoutFormats);
}

/**
 * Whether `x.post('/path', …)` registers a route or makes a request, however
 * the receiver is named. A registration passes what handles the request: a
 * function, or a reference or a call that gives one. A client's call passes
 * data (an object, an array, a string, a number), or passes a name and has
 * its answer used as an answer is: awaited, returned, or given a `.then`.
 */
export function registersRoute(call: ts.CallExpression): boolean {
  const last = unwrap(call.arguments[call.arguments.length - 1]!);
  if (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) return true;
  if (!ts.isIdentifier(last) && !ts.isPropertyAccessExpression(last) && !ts.isCallExpression(last)) return false;
  let whole: ts.Node = call;
  while (ts.isParenthesizedExpression(whole.parent) || ts.isAsExpression(whole.parent) || ts.isNonNullExpression(whole.parent) || ts.isSatisfiesExpression(whole.parent)) whole = whole.parent;
  const parent = whole.parent;
  if (ts.isAwaitExpression(parent) || ts.isReturnStatement(parent)) return false;
  if (ts.isArrowFunction(parent) && parent.body === whole) return false;
  return !(ts.isPropertyAccessExpression(parent) && ['then', 'catch', 'finally'].includes(parent.name.text));
}
