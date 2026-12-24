/**
 * The routes a TypeScript or JavaScript file registers by calling a router:
 * `app.get('/x', handler)`, a path given once to `route('/x')` and handlers
 * chained on it, a route named before its path, Hono's `on(methods, paths,
 * handler)`, and Fastify's `route({ method, url, handler })`. Whether what
 * is called is a router is {@link routerFramework}'s to say (ts-routes.ts);
 * what the handler does with the body is ts-input.ts's.
 */

import ts from 'typescript';
import { stableId } from '@recurrsive/core';
import type { EndpointFact, FactLocation, HttpFramework, PassedFact, Presence } from '@recurrsive/core';
import { checksInput, checksWhatItReads, handsBodyTo, takesFromBody } from './ts-input.js';
import { objectProps } from './ts-options.js';
import { isConditional, mayHandOn, stepsOf, type StepReader } from './ts-passed.js';
import { isHttpClient, registersRoute, routedPath, routerFramework, routerOf } from './ts-routes.js';
import { armOf, rootIdentifier, stringValue, unwrap } from './ts-syntax.js';

/** A call as its readers see it: the callee, its dotted text (`client.messages.create`) and its last name (`create`). */
export interface CallSite {
  call: ts.CallExpression;
  callee: ts.Expression;
  text: string | undefined;
  last: string | undefined;
}

/** Fastify's hooks that run before a route's handler, in the order they do. */
export const ROUTE_HOOKS = ['onRequest', 'preParsing', 'preValidation', 'preHandler'] as const;
/** The hooks that run before the body is read. */
const BEFORE_BODY: ReadonlySet<string> = new Set(['onRequest', 'preParsing']);

/** What one of Fastify's hooks is given, as steps a request passes through. */
export const hookSteps = (hook: string, given: readonly ts.Expression[], reader: StepReader): PassedFact[] => (
  stepsOf(given, reader).map((step) => (BEFORE_BODY.has(hook) ? Object.assign(step, { beforeBody: true as const }) : step)));

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
/** What a router is called when nothing but its name says what it is. */
export const ROUTER_RECEIVER = /^(app|server|router|api|fastify|instance|r|route|routes|hono|v1|admin|publicRoutes|protectedRoutes|[a-z]+Router|[a-z]+Routes|[a-z]+App)$/i;

/** The frameworks whose routes are asked in the order they are registered, each until one hands nothing on; what is known by its name alone may be one's. */
const ASKED_IN_TURN: ReadonlySet<HttpFramework> = new Set(['express', 'koa', 'hono', 'unknown']);

/** Whether a handler written in place takes something from the request's body; unknown for one written elsewhere. */
function readsBody(handler: ts.Node | undefined, framework: HttpFramework): Presence {
  if (!handler) return 'unknown';
  if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) return takesFromBody(handler, framework) ? 'present' : 'absent';
  return 'unknown';
}

/** What a handler that takes the body and does not check it hands it to: a function that checks what it is handed is one call away. */
function handedBy(handler: ts.Node | undefined, framework: HttpFramework, facts: Pick<EndpointFact, 'readsBody' | 'hasValidation'>): Pick<EndpointFact, 'bodyHandedTo'> {
  if (!handler || facts.readsBody !== 'present' || facts.hasValidation) return {};
  const handed = handsBodyTo(handler, framework);
  return handed.length > 0 ? { bodyHandedTo: handed } : {};
}

/** A route whose schema says `hide: true`: @fastify/swagger leaves it out of the description it builds. */
const hiddenBy = (schema: ts.Node | undefined): { hidden?: true } => (
  objectProps(schema).get('hide')?.kind === ts.SyntaxKind.TrueKeyword ? { hidden: true } : {});

/** Whether an expression can be what answers a request: a function, or a name or a call that gives one (data cannot). */
function canAnswer(e: ts.Expression): boolean {
  const given = unwrap(e);
  return ts.isArrowFunction(given) || ts.isFunctionExpression(given) || ts.isIdentifier(given) || ts.isPropertyAccessExpression(given) || ts.isCallExpression(given);
}

/** What answers a route, with the options and the middleware it is registered with. */
interface Answering {
  handler: ts.Expression;
  options: Map<string, ts.Expression>;
  middleware: readonly ts.Expression[];
  /** The handler is the `handler` of the options, not an argument of its own. */
  inOptions: boolean;
}

/**
 * What answers a route among a registration's arguments after its path:
 * the last of them, or of the list that is the last (`post('/items',
 * [check, save])`), or the `handler` of the options when the last is an
 * object that has one (Fastify's `post('/items', { schema, handler })`).
 */
function answering(registeredWith: readonly ts.Expression[]): Answering | undefined {
  let rest = registeredWith;
  for (let end = rest[rest.length - 1]; end && ts.isArrayLiteralExpression(unwrap(end)); end = rest[rest.length - 1]) {
    rest = [...rest.slice(0, -1), ...(unwrap(end) as ts.ArrayLiteralExpression).elements];
  }
  const last = rest[rest.length - 1];
  if (!last) return undefined;
  const given = objectProps(ts.isObjectLiteralExpression(unwrap(last)) ? last : undefined).get('handler');
  if (given && canAnswer(given)) return { handler: given, options: objectProps(last), middleware: rest.slice(0, -1), inOptions: true };
  return { handler: last, options: objectProps(rest.length >= 2 ? rest[0] : undefined), middleware: rest.slice(0, -1), inOptions: false };
}

/** The texts an argument gives: one, or each of a list. */
function texts(e: ts.Expression): string[] {
  const one = stringValue(e);
  if (one !== undefined) return [one];
  return ts.isArrayLiteralExpression(e) ? e.elements.flatMap((el) => stringValue(el) ?? []) : [];
}

/** What the reader of a file gives the readers of its routes. */
export interface RouteFile {
  path: string;
  sf: ts.SourceFile;
  /** The framework the file is written for, by what it imports: a router known by its name alone is that one's. */
  framework: HttpFramework;
  loc: (node: ts.Node) => FactLocation;
  /** Where a call stands among those that register something ({@link FactLocation.endColumn}). */
  placed: (call: ts.CallExpression) => FactLocation;
  steps: StepReader;
  /** Keeps a route, with what answers it and what it is registered on. */
  add: (endpoint: EndpointFact, handler: ts.Node | undefined, on: ts.Expression) => void;
}

/** The reader of the routes a file's calls register: given each call of the file, it adds the routes the call registers. */
export function routeRegistrations(file: RouteFile): (site: CallSite) => void {
  const { path, sf, loc } = file;

  /** Whether a route's options or its handler check what the request sends. */
  const validates = (r: Answering, framework: HttpFramework): boolean =>
    r.options.has('schema') || checksInput(r.handler) || checksWhatItReads(r.handler, framework);

  /** What a route is registered with that runs before its handler: the hooks among its options in the order they run, and its middleware. */
  const passes = (r: Pick<Answering, 'options' | 'middleware'>): Pick<EndpointFact, 'passes'> => ({
    passes: [[...ROUTE_HOOKS.flatMap((hook) => { const given = r.options.get(hook); return given ? hookSteps(hook, [given], file.steps) : []; }), ...stepsOf(r.middleware, file.steps)]],
  });

  /** What a call registers a route on, and in which arm of a condition. */
  const registeredOn = (on: ts.Expression, call: ts.CallExpression): Pick<EndpointFact, 'router' | 'arm'> => {
    const arm = armOf(call);
    return { ...routerOf(on), ...(arm !== undefined ? { arm } : {}) };
  };

  /** One route a call registers: its method and path, what it is registered on, and what answers it. */
  const add = (call: ts.CallExpression, method: string, route: string, on: ts.Expression, framework: HttpFramework, answer: Answering): void => {
    const handedOn = ASKED_IN_TURN.has(framework) ? mayHandOn(answer.handler, file.steps) : [];
    if (isConditional(call)) for (const step of handedOn) step.maybe = true;
    const endpoint: EndpointFact = {
      id: stableId('endpoint', path, method, route, call.getStart(sf)),
      method,
      path: route,
      framework,
      ...registeredOn(on, call),
      loc: file.placed(call),
      ...hiddenBy(answer.options.get('schema')),
      hasValidation: validates(answer, framework),
      readsBody: readsBody(answer.handler, framework),
      ...passes(answer),
      ...(handedOn.length > 0 ? { mayHandOn: handedOn } : {}),
    };
    Object.assign(endpoint, handedBy(answer.handler, framework, endpoint));
    file.add(endpoint, answer.handler, on);
  };

  /** Whether a name alone says a method is called on a router, for a path that says it is one. */
  const namedLikeRouter = (name: string | undefined, route: string): boolean =>
    (route.startsWith('/') || route === '*') && name !== undefined && ROUTER_RECEIVER.test(name);

  // app.get('/x', …), router.post('documents.list', …), router.get('user', '/users/:id', …)
  const routeCall = (call: ts.CallExpression, callee: ts.PropertyAccessExpression, method: string): void => {
    const first = stringValue(call.arguments[0]);
    if (first === undefined || call.arguments.length < 2) return;
    // What a package that sends requests made is a client, whatever it is called; what is chained on `route('/x')` takes its path from there
    if (isHttpClient(callee.expression) || routedPath(callee.expression)) return;
    const bound = routerFramework(callee.expression);
    // A route given a name before its path (`router.get('user', '/users/:id', show)`, @koa/router): the path is the second
    const second = stringValue(call.arguments[1]);
    const named = call.arguments.length >= 3 && second !== undefined && second.startsWith('/') && !first.startsWith('/');
    const route = named ? second : first;
    // A router its binding shows takes any path; one known by its name alone, a path that says it is one
    if (!bound && !namedLikeRouter(rootIdentifier(callee), route)) return;
    const answer = answering(call.arguments.slice(named ? 2 : 1));
    if (!answer || (!answer.inOptions && !registersRoute(call))) return;
    add(call, method, route, callee.expression, bound ?? file.framework, answer);
  };

  // router.route('/books').get(list).post(create): the path is given once, to the call the handlers are chained on
  const routeChain = (call: ts.CallExpression, callee: ts.PropertyAccessExpression, method: string): void => {
    const routed = routedPath(callee.expression);
    if (!routed || isHttpClient(routed.router)) return;
    const bound = routerFramework(routed.router);
    const on = unwrap(routed.router);
    if (!bound && !namedLikeRouter(ts.isIdentifier(on) ? on.text : undefined, routed.path)) return;
    const answer = answering(call.arguments);
    // What is chained on a route is what answers it
    if (!answer || !canAnswer(answer.handler)) return;
    add(call, method, routed.path, routed.router, bound ?? file.framework, answer);
  };

  // Hono's app.on('POST', '/posts', handler) and app.on(['PUT', 'PATCH'], ['/posts/:id'], handler): on anything else, `on` listens for an event
  const routeOn = (call: ts.CallExpression, callee: ts.PropertyAccessExpression): void => {
    if (call.arguments.length < 3 || routerFramework(callee.expression) !== 'hono') return;
    const answer = answering(call.arguments.slice(2));
    if (!answer) return;
    for (const method of texts(call.arguments[0]!)) {
      for (const route of texts(call.arguments[1]!)) add(call, method.toUpperCase(), route, callee.expression, 'hono', answer);
    }
  };

  // fastify.route({ method, url, schema })
  const routeObject = (call: ts.CallExpression, callee: ts.PropertyAccessExpression): void => {
    const options = call.arguments[0];
    if (!options || !ts.isObjectLiteralExpression(options)) return;
    const p = objectProps(options);
    const url = stringValue(p.get('url') ?? p.get('path'));
    if (!url) return;
    const m = p.get('method');
    const methods = m && ts.isArrayLiteralExpression(m) ? m.elements.map((e) => stringValue(e) ?? '?') : [stringValue(m) ?? 'ALL'];
    const handler = p.get('handler');
    for (const method of methods) {
      const endpoint: EndpointFact = {
        id: stableId('endpoint', path, method.toUpperCase(), url, call.getStart(sf)),
        method: method.toUpperCase(), path: url, framework: file.framework, ...registeredOn(callee.expression, call), loc: loc(call), ...hiddenBy(p.get('schema')), hasValidation: p.has('schema'),
        readsBody: readsBody(handler, file.framework),
        ...passes({ options: p, middleware: [] }),
      };
      Object.assign(endpoint, handedBy(handler, file.framework, endpoint));
      file.add(endpoint, handler, callee.expression);
    }
  };

  return ({ call, callee, last }) => {
    if (!ts.isPropertyAccessExpression(callee) || !last) return;
    if (HTTP_METHODS.has(last.toLowerCase())) {
      routeCall(call, callee, last.toUpperCase());
      if (call.arguments.length >= 1) routeChain(call, callee, last.toUpperCase());
    } else if (last === 'on') routeOn(call, callee);
    else if (last === 'route') routeObject(call, callee);
  };
}
