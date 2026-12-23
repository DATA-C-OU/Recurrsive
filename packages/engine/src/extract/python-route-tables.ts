/**
 * How Python's web frameworks write routes, one row for each way: what makes
 * a router, what gives it an address, what registers a route on it, and how
 * a class says where its views are. ./python-routes.ts reads a file by these
 * rows; a framework that writes routes another way is a row here.
 */

import type { HttpFramework } from '@recurrsive/core';

export const HTTP = 'get|post|put|patch|delete|head|options';
const METHODS = HTTP.split('|');

/** What aiohttp's `add_route` takes first; Starlette's and Falcon's takes the path. */
export const METHOD = new RegExp(`^(\\*|${HTTP.toUpperCase()})$`);
/** The methods of a class that answer a request, by the HTTP method they are named for: Tornado's `get`, Falcon's `on_get`. */
const ANSWERS = new RegExp(`^(?:on_)?(${HTTP})$`);
/** The HTTP method a method of a class answers, by its name; undefined for one that answers none. */
export const methodAnswered = (name: string): string | undefined => ANSWERS.exec(name)?.[1];

/** What a router or an application made in another file is called, when its name is all there is to go by. */
export const ROUTER_NAME = /^(app|router|api|bp|blueprint|[a-z_]+_router|[a-z_]+_bp)$/;

// ── What makes a router ──────────────────────────────────────────────────────

/** How a router is made: what of the call says where its routes' paths start, and what it is on from then. */
export interface Makes {
  /** The keywords that give the prefix. */
  prefix: readonly string[];
  /** Given none, its first argument names it, and its paths start with that name. */
  named?: true;
  /** What it is made on: its first argument, or the object whose method makes it. */
  onto?: 'argument' | 'object';
}
const PREFIX: Makes = { prefix: ['prefix', 'url_prefix'] };
const MAKES: ReadonlyMap<string, Makes> = new Map<string, Makes>([
  ...['FastAPI', 'APIRouter', 'Router', 'Flask', 'Blueprint', 'Starlette', 'RouteTableDef', 'Application', 'App', 'API'].map((name): [string, Makes] => [name, PREFIX]),
  // Flask-RESTful, Flask-RESTX and Flask-Smorest
  ['Api', { prefix: ['prefix'], onto: 'argument' }],
  ['Namespace', { prefix: ['path'], named: true }],
  ['namespace', { prefix: ['path'], named: true, onto: 'object' }],
]);
/** A class a project makes from one of these keeps its name at the end: `PrefectRouter`, `VersionedAPIRouter`, `IndicoBlueprint`. */
const MADE_FROM = /(?:FastAPI|Router|Flask|Blueprint|Starlette|Api)$/;
/** How what is called makes a router, by its name alone, whichever module it comes through: what is made is one only when a route is registered on it. */
export const makerNamed = (name: string): Makes | undefined => MAKES.get(name) ?? MAKES.get(MADE_FROM.exec(name)?.[0] ?? '');

// ── What gives one its address ───────────────────────────────────────────────

/** How a call puts one router on another: where it takes each (`'object'`: what it is called on) and the prefix, and whether the prefix takes the place of the router's own. */
export interface Mounts { router: number | 'object'; onto: number | 'object'; named: string; at: number; prefix: string; replaces?: true }
export const MOUNTS: ReadonlyMap<string, Mounts> = new Map<string, Mounts>([
  ['include_router', { router: 0, onto: 'object', named: 'router', at: Infinity, prefix: 'prefix' }],
  ['register_blueprint', { router: 0, onto: 'object', named: 'blueprint', at: Infinity, prefix: 'url_prefix', replaces: true }],
  ['add_namespace', { router: 0, onto: 'object', named: 'ns', at: 1, prefix: 'path', replaces: true }],
  ['init_app', { router: 'object', onto: 0, named: 'app', at: Infinity, prefix: 'prefix' }],
  ['mount', { router: 1, onto: 'object', named: 'app', at: 0, prefix: 'path' }],
  ['add_subapp', { router: 1, onto: 'object', named: 'subapp', at: 0, prefix: 'prefix' }],
]);

// ── What registers a route ───────────────────────────────────────────────────

/** How a call registers a route: where it takes the path and what answers, and what the call says by itself. */
export interface Registers extends Says { path: number; pathNamed: string; handler: number; handlerNamed: string }
interface Says {
  /** The method, when it is the call's own. */
  method?: string;
  /** What it answers is a connection kept open, not a request. */
  connection?: true;
  /** What answers is a class: anything else is another function of the same name. */
  byClass?: true;
  /** Every argument from the path on is a path. */
  several?: true;
  /** The path may be the rest of one its router starts: any other starts with a slash, or is empty. */
  anyStart?: true;
  /** The framework whose call it is, whatever the file imports (a class of the project's own made from a `Blueprint`). */
  of?: HttpFramework;
}
const answering = (path: number, pathNamed: string, handler: number, handlerNamed: string, says: Says = {}): Registers => ({ path, pathNamed, handler, handlerNamed, ...says });

/** Starlette's and Falcon's `add_route`, and aiohttp's, which takes the method first. */
export const ADD_ROUTE = answering(0, 'path', 1, 'route');
export const addRouteFor = (method: string): Registers => answering(1, 'path', 2, 'handler', { method: method === '*' ? 'ALL' : method });

/** Methods of an application or a router. */
export const ON_ROUTER: ReadonlyMap<string, Registers> = new Map([
  ['add_url_rule', answering(0, 'rule', 2, 'view_func', { anyStart: true, of: 'flask' })],
  ['add_resource', answering(1, 'urls', 0, 'resource', { byClass: true, several: true, method: 'ALL', of: 'flask' })],
  ['add_api_route', answering(0, 'path', 1, 'endpoint', { of: 'fastapi' })],
  ['add_api_websocket_route', answering(0, 'path', 1, 'endpoint', { connection: true, of: 'fastapi' })],
  ['add_websocket_route', answering(0, 'path', 1, 'route', { connection: true })],
]);
/** Methods of aiohttp's `app.router`. */
export const ON_APPLICATIONS_ROUTER: ReadonlyMap<string, Registers> = new Map([
  ...METHODS.map((method): [string, Registers] => [`add_${method}`, answering(0, 'path', 1, 'handler', { method: method.toUpperCase() })]),
  ['add_view', answering(0, 'path', 1, 'handler', { method: 'ALL' })],
]);
/** What Starlette's and FastAPI's routing modules give, by its full name. */
export const ROUTING: ReadonlyMap<string, Registers> = new Map([
  ['Route', answering(0, 'path', 1, 'endpoint')], ['APIRoute', answering(0, 'path', 1, 'endpoint')],
  ['WebSocketRoute', answering(0, 'path', 1, 'endpoint', { connection: true })], ['APIWebSocketRoute', answering(0, 'path', 1, 'endpoint', { connection: true })],
]);
/** What aiohttp's `web` gives. */
export const AIOHTTP: ReadonlyMap<string, Registers> = new Map([
  ...METHODS.map((method): [string, Registers] => [method, answering(0, 'path', 1, 'handler', { method: method.toUpperCase() })]),
  ['view', answering(0, 'path', 1, 'handler', { method: 'ALL' })],
]);

// ── What a decorator declares ────────────────────────────────────────────────

/** On a function: `@app.get("/x")`, `@bp.route("/x", methods=["POST"])`. */
export const ON_FUNCTION = new RegExp(`^((?:self\\.)?\\w+)\\.(${HTTP}|route|api_route)$`);
/** On a class, whose methods answer: Flask-RESTX's and Flask-Smorest's `@ns.route("/x")`, aiohttp's `@routes.view("/x")`; by the decorator, the framework it is of. */
export const ON_CLASS = /^([\w.]+)\.(route|view)$/;
export const CLASS_DECORATORS: Readonly<Record<string, HttpFramework>> = { route: 'flask', view: 'aiohttp' };
/** On a method of a view that is a class, which says where it is: Flask-AppBuilder's and Flask-Admin's `@expose("/x")`. */
export const EXPOSES = /^(flask_appbuilder|flask_admin)\b/;
/** Flask-AppBuilder's own classes that say no address: a view or an API made from one is at its own name. */
export const NAMED_FOR_CLASS = /^(?:Base|BaseForm|BaseCRUD|BaseModel|SimpleForm|PublicForm|Model|ModelRest|RestCRUD|MasterDetail|Multiple|DirectByChart|GroupByChart|Chart|TimeChart)(View|Api)$/;

/** In the order they are looked for: FastAPI is Starlette's too, and an extension of Flask's (`flask_restx`) Flask. */
export const FRAMEWORKS: readonly HttpFramework[] = ['fastapi', 'flask', 'starlette', 'aiohttp', 'tornado', 'falcon'];
