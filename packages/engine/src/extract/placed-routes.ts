/**
 * Routes named by where their files are.
 *
 * A framework that routes by placement takes a file's place as the URL and
 * what the file exports as the methods it answers. Each file is read once
 * for what it offers a framework (the exports one may call, how its default
 * export is made, what its code does with a request's body), and the
 * project's files are then joined: a convention says which place is a
 * route's and which export answers which method. One table holds the
 * conventions (Next.js, Nuxt, Astro, Remix and React Router, SvelteKit,
 * SolidStart), so another framework is another row. Where an application lists its routes in a file
 * instead (React Router's `app/routes.ts`), the list names the URL and the
 * place does not.
 */

import ts from 'typescript';
import { stableId } from '@recurrsive/core';
import type { EndpointFact, ExportFact, FactLocation, HttpFramework, ImportFact, Presence, SymbolFact } from '@recurrsive/core';
import { checksInput, checksWhatItReads, handsBodyTo, takesFromBody, type HandedTo } from './ts-input.js';
import { unwrap } from './ts-syntax.js';
import { withoutSlashes } from './patterns.js';
import { parseSource, scriptKindOf } from './ts-parse.js';

// ── What a file offers ───────────────────────────────────────────────────

/** What code does with the request's body: whether it takes something from it, whether anything checks it, and what it hands it to unchecked. */
type BodyReading = Pick<RouteModuleFact, 'readsBody' | 'hasValidation' | 'handsBodyTo'>;

/** An export a convention reads: where it is written, and the function it is when one is written in the file. */
interface HandlerExport {
  name: string;
  loc: FactLocation;
  handler?: string;
  /** What this handler does with the body, in a module that holds other handlers too: read without what the others are. */
  body?: BodyReading;
  /** The module it is passed on from, and its name there (`export { action } from './editor.server'`): its code is in that module. */
  from?: { specifier: string; name: string };
}

/** How a module's default export is made. */
interface DefaultExport {
  loc: FactLocation;
  handler?: string;
  /** A function written in place, a call that gives one (`defineEventHandler(…)`), or anything else. */
  madeBy: 'function' | 'call' | 'other';
  /** The function called to make it, by its name. */
  callee?: string;
  /** A function in it takes the request as `event`, as h3's handlers do. */
  takesEvent: boolean;
}

/** What a module exports that a framework may call to answer a request, and what the module's code does with the request's body. */
export interface RouteModuleFact {
  file: string;
  exports: HandlerExport[];
  default?: DefaultExport;
  readsBody: Presence;
  hasValidation: boolean;
  /** The calls the module hands the body to, when it takes the body and nothing in it checks it. */
  handsBodyTo?: HandedTo[];
}

/** A route an application lists in its route configuration: the URL, and the module that answers it. */
interface ListedRoute {
  url: string;
  module: string;
  loc: FactLocation;
}

/** React Router's `app/routes.ts`: the routes it lists, and whether it also takes routes from their files' places. */
export interface RouteConfigFact {
  file: string;
  listed: ListedRoute[];
  byPlace: boolean;
}

const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
/** The names a convention reads among a module's exports: a method's, `ALL`, Remix's two, and SvelteKit's three. */
const READ_EXPORTS: ReadonlySet<string> = new Set([...METHODS, 'ALL', 'loader', 'action', 'fallback', 'load', 'actions']);
/** Where a default export alone can be a route: Next.js's `pages/api`, Nuxt's `server/api` and `server/routes`. */
const DEFAULT_EXPORT_PLACES = /(^|\/)(pages\/api|server\/(api|routes))\//;
const CODE_FILE = /\.[cm]?[jt]sx?$/;

const isFunction = (node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration =>
  ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node);

/** Whether a function, or one written inside an expression, takes the request as `event`. */
function takesEvent(node: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found) return;
    const first = isFunction(n) ? n.parameters[0]?.name : undefined;
    if (first && ts.isIdentifier(first) && /^_?(event|evt)$/.test(first.text)) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** What a name at the top of a file is bound to: a function, or what a variable is given. */
function boundAtTop(sf: ts.SourceFile, name: string): ts.Node | undefined {
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name?.text === name) return st;
    if (!ts.isVariableStatement(st)) continue;
    const declared = st.declarationList.declarations.find((d) => ts.isIdentifier(d.name) && d.name.text === name);
    if (declared?.initializer) return unwrap(declared.initializer);
  }
  return undefined;
}

/**
 * What answers when a module's default export is a route's handler: the
 * default export of a module placed where one is a route, to be named as a
 * handler before the file's functions are.
 */
export function defaultHandlerOf(sf: ts.SourceFile, path: string): ts.Node | undefined {
  return DEFAULT_EXPORT_PLACES.test(path) ? defaultExportOf(sf) : undefined;
}

/** The module's default export, as a node: `export default …`, or a function declared so. */
function defaultExportOf(sf: ts.SourceFile): ts.Node | undefined {
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st) && !st.isExportEquals) {
      const made = unwrap(st.expression);
      return ts.isIdentifier(made) ? (boundAtTop(sf, made.text) ?? made) : made;
    }
    const modifiers = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
    if (modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) return st;
  }
  return undefined;
}

/**
 * What a module's code does with the request's body: whether it takes
 * something from it, whether anything in it checks it, and, when it takes
 * the body and nothing checks it, what it hands it to (a function that
 * checks what it is handed is one call away).
 */
function bodyOf(sf: ts.SourceFile): BodyReading {
  const readsBody: Presence = takesFromBody(sf, 'unknown') ? 'present' : 'absent';
  const hasValidation = checksInput(sf) || checksWhatItReads(sf, 'unknown');
  const handed = readsBody === 'present' && !hasValidation ? handsBodyTo(sf, 'unknown') : [];
  return { readsBody, hasValidation, ...(handed.length > 0 ? { handsBodyTo: handed } : {}) };
}

/**
 * A module as one of its handlers has it: the same text with what the other
 * handlers are blanked, each place where it was. A module that answers GET
 * and POST is not one piece of code: the check GET makes of its query says
 * nothing of the body POST takes, and the body POST takes is not GET's.
 * What the handlers share (a schema, a helper) stays, for each of them.
 */
function withoutOthers(sf: ts.SourceFile, others: readonly ts.Node[]): ts.SourceFile {
  const spans = others.map((node) => ({ from: node.getStart(sf), to: node.getEnd() })).sort((a, b) => a.from - b.from);
  const parts: string[] = [];
  let at = 0;
  for (const span of spans) {
    if (span.from < at) continue;
    parts.push(sf.text.slice(at, span.from), sf.text.slice(span.from, span.to).replace(/[^\r\n]/g, ' '));
    at = span.to;
  }
  parts.push(sf.text.slice(at));
  return parseSource(sf.fileName, parts.join(''), true, scriptKindOf(sf.fileName));
}

/** What each handler of a module that holds several does with the body, by the export's name; none for a module of one handler, read whole. */
function bodiesOf(sf: ts.SourceFile, handlers: ReadonlyMap<string, ts.Node>): Map<string, BodyReading> {
  const bodies = new Map<string, BodyReading>();
  for (const [name, own] of handlers) {
    const others = [...new Set(handlers.values())].filter((node) => node !== own);
    if (others.length === 0) continue;
    bodies.set(name, bodyOf(withoutOthers(sf, others)));
  }
  return bodies;
}

/**
 * What a TypeScript or JavaScript module offers a framework that routes by
 * placement, or undefined when it offers nothing one reads: no export named
 * for a method or as Remix names its two, and no default export in a place
 * where a default export is a route.
 */
export function routeModuleOf(
  sf: ts.SourceFile,
  path: string,
  own: { exports: readonly ExportFact[]; imports: readonly ImportFact[]; symbols: readonly SymbolFact[] },
  read: { loc: (node: ts.Node) => FactLocation; defaultHandler?: string },
): RouteModuleFact | undefined {
  if (!CODE_FILE.test(path)) return undefined;
  const atTop = (name: string): SymbolFact | undefined => own.symbols.find((s) => s.name === name && !s.qualifiedName.slice(s.qualifiedName.indexOf('#') + 1).includes('.'));
  const readExports = own.exports.filter((e) => READ_EXPORTS.has(e.name));
  /** What each handler is in the file: the function, or whatever its name is bound to (SvelteKit's `actions` is an object of them). */
  const valueOf = (local: string): ts.Node | undefined => {
    const named = boundAtTop(sf, local);
    return named && ts.isIdentifier(named) ? (boundAtTop(sf, named.text) ?? named) : named;
  };
  const values = new Map(readExports.flatMap((e) => { const value = valueOf(e.local ?? e.name); return value ? [[e.name, value] as const] : []; }));
  const bodies = bodiesOf(sf, values);
  const written: HandlerExport[] = readExports.map((e) => {
    const local = e.local ?? e.name;
    // An export that only names a function of the file is that function: `export const GET = handler`
    const named = boundAtTop(sf, local);
    const symbol = atTop(local) ?? (named && ts.isIdentifier(named) ? atTop(named.text) : undefined);
    const body = bodies.get(e.name);
    return { name: e.name, loc: e.loc, ...(symbol ? { handler: symbol.qualifiedName } : {}), ...(body ? { body } : {}) };
  });
  const passedOn: HandlerExport[] = own.imports.flatMap((i) => Object.entries(i.reexport ?? {})
    .filter(([as]) => READ_EXPORTS.has(as))
    .map(([as, name]) => ({ name: as, loc: i.loc, from: { specifier: i.specifier, name } })));
  const handlers = [...written, ...passedOn];
  const made = defaultHandlerOf(sf, path);
  if (handlers.length === 0 && !made) return undefined;
  // A function declared as the default export is a symbol of the file; one handed to a call was named when the file was read
  const declared = made && ts.isFunctionDeclaration(made) ? own.symbols.find((s) => s.loc.line === read.loc(made).line && s.loc.column === read.loc(made).column) : undefined;
  const handler = read.defaultHandler ?? declared?.qualifiedName;
  const callee = made && ts.isCallExpression(made) ? (ts.isIdentifier(made.expression) ? made.expression.text : ts.isPropertyAccessExpression(made.expression) ? made.expression.name.text : undefined) : undefined;
  return {
    file: path,
    exports: handlers,
    ...(made ? {
      default: {
        loc: read.loc(made),
        ...(handler ? { handler } : {}),
        madeBy: isFunction(made) ? 'function' : ts.isCallExpression(made) ? 'call' : 'other',
        ...(callee ? { callee } : {}),
        takesEvent: takesEvent(made),
      },
    } : {}),
    ...bodyOf(sf),
  };
}

// ── A route configuration ────────────────────────────────────────────────

const ROUTE_CONFIG_FILE = /(^|\/)app\/routes\.[cm]?[jt]s$/;
/** Functions that give the routes of a directory by their files' places: `flatRoutes()`, `autoRoutes()`. */
const READS_PLACES = /^(flat|auto|hybrid)Routes$/;

const joined = (prefix: string, part: string): string => [prefix, withoutSlashes(part)].filter((p) => p !== '').join('/');
const textOf = (node: ts.Node | undefined): string | undefined => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined);

/**
 * The routes `app/routes.ts` lists: `index(file)`, `route(pattern, file,
 * children?)`, `layout(file, children)` and `prefix(path, children)`, a
 * child's path under its parent's. A layout has no URL of its own and is
 * not a route; a call that reads the routes directory (`flatRoutes()`) says
 * the places name routes too.
 */
export function routeConfigOf(sf: ts.SourceFile, path: string, loc: (node: ts.Node) => FactLocation): RouteConfigFact | undefined {
  if (!ROUTE_CONFIG_FILE.test(path)) return undefined;
  const config: RouteConfigFact = { file: path, listed: [], byPlace: false };
  const seen = new Set<string>();

  const call = (node: ts.CallExpression, prefix: string): void => {
    const name = ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : undefined;
    const [first, second] = node.arguments;
    const children = node.arguments.filter((a) => ts.isArrayLiteralExpression(unwrap(a)));
    if (name !== undefined && READS_PLACES.test(name)) config.byPlace = true;
    else if (name === 'index' && textOf(first) !== undefined) config.listed.push({ url: `/${prefix}`, module: textOf(first)!, loc: loc(node) });
    else if (name === 'route' && textOf(first) !== undefined) {
      const url = joined(prefix, textOf(first)!);
      if (textOf(second) !== undefined) config.listed.push({ url: `/${url}`, module: textOf(second)!, loc: loc(node) });
      for (const c of children) list(c, url);
    } else if (name === 'prefix' && textOf(first) !== undefined) for (const c of children) list(c, joined(prefix, textOf(first)!));
    else if (name === 'layout') for (const c of children) list(c, prefix);
    else node.arguments.forEach((a) => list(a, prefix));
  };

  const list = (node: ts.Node, prefix: string): void => {
    const n = ts.isSpreadElement(node) ? unwrap(node.expression) : ts.isExpression(node) ? unwrap(node) : node;
    if (ts.isArrayLiteralExpression(n)) n.elements.forEach((e) => list(e, prefix));
    else if (ts.isCallExpression(n)) call(n, prefix);
    else if (ts.isIdentifier(n)) {
      if (seen.has(n.text)) return;
      seen.add(n.text);
      const bound = boundAtTop(sf, n.text);
      if (bound) list(bound, prefix);
    } else ts.forEachChild(n, (c) => list(c, prefix));
  };

  const exported = sf.statements.find((st): st is ts.ExportAssignment => ts.isExportAssignment(st) && !st.isExportEquals);
  if (exported) list(exported.expression, '');
  return config;
}

// ── The conventions ──────────────────────────────────────────────────────

/** The route a file's place gives: its URL, the method when the file's name says one, and the directory the convention reads. */
interface Place {
  url: string;
  method?: string;
  /** The directory the convention reads, as the path has it (`apps/web/app/routes`). */
  root: string;
}

/** A handler of a module, with the method it answers. */
type Answer = Omit<HandlerExport, 'name'> & { method: string };

/** An export as the answer to a method. */
const answering = ({ name: _name, ...written }: HandlerExport, method: string): Answer => ({ ...written, method });

interface Convention {
  framework: HttpFramework;
  /** The route a place names; `path` is relative to the package the file is in. */
  place(path: string): Place | undefined;
  /** The handlers a module gives that route. */
  answers(module: RouteModuleFact, place: Place): Answer[];
}

/** A path's parts before and after the first directory named `root` in it (`app/api/x/route.ts` and `app`: nothing before, `api/x/route.ts` after). */
function under(path: string, root: string): { before: string[]; rest: string[] } | undefined {
  const parts = path.split('/');
  const rootParts = root.split('/');
  for (let at = 0; at + rootParts.length < parts.length; at++) {
    if (rootParts.every((p, i) => parts[at + i] === p)) return { before: parts.slice(0, at), rest: parts.slice(at + rootParts.length) };
  }
  return undefined;
}

const urlOf = (segments: readonly string[]): string => `/${segments.join('/')}`;
const rootOf = (before: readonly string[], root: string): string => [...before, root].join('/');
const withoutExtension = (file: string): string => file.replace(CODE_FILE, '');
const isDeclarations = (file: string): boolean => /\.d\.[cm]?ts$/.test(file);

/** The exports named for the method they answer. */
const byMethodName = (names: ReadonlySet<string>) => (module: RouteModuleFact): Answer[] =>
  module.exports.filter((e) => names.has(e.name)).map((e) => answering(e, e.name));

/** Next.js, App Router: a `route.ts` anywhere under `app`. A group `(name)` and a slot `@name` are not in the URL; a folder `_name` is private. */
const nextApp: Convention = {
  framework: 'nextjs',
  place(path) {
    const at = under(path, 'app');
    if (!at || !/^route\.[cm]?[jt]sx?$/.test(at.rest.at(-1)!)) return undefined;
    const folders = at.rest.slice(0, -1);
    if (folders.some((f) => f.startsWith('_'))) return undefined;
    return { url: urlOf(folders.filter((f) => !/^\(.*\)$/.test(f) && !f.startsWith('@'))), root: rootOf(at.before, 'app') };
  },
  answers: byMethodName(METHODS),
};

/** Next.js, Pages Router: a module under `pages/api` answers every method with its default export. */
const nextPages: Convention = {
  framework: 'nextjs',
  place(path) {
    const at = under(path, 'pages/api');
    if (!at || !CODE_FILE.test(at.rest.at(-1)!) || isDeclarations(at.rest.at(-1)!)) return undefined;
    const name = withoutExtension(at.rest.at(-1)!);
    return { url: urlOf(['api', ...at.rest.slice(0, -1), ...(name === 'index' ? [] : [name])]), root: rootOf(at.before, 'pages/api') };
  },
  answers: (module) => (module.default ? [{ method: 'ALL', loc: module.default.loc, ...(module.default.handler ? { handler: module.default.handler } : {}) }] : []),
};

const NITRO_METHODS: ReadonlySet<string> = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'query', 'connect', 'trace']);
const NITRO_ENVIRONMENTS: ReadonlySet<string> = new Set(['dev', 'prod', 'prerender']);
const NITRO_ROOTS: ReadonlyArray<readonly [string, readonly string[]]> = [['server/api', ['api']], ['server/routes', []]];

/** What a Nitro route file's name says past the route's own name: `users.get.dev` is `users`, for GET. A test, or a WebSocket's file (`.ws`), is no route. */
function nitroName(file: string): { name: string; method?: string } | undefined {
  const parts = withoutExtension(file).split('.');
  if (NITRO_ENVIRONMENTS.has(parts.at(-1)!)) parts.pop();
  const last = parts.at(-1)!;
  if (parts.length > 1 && ['test', 'spec', 'ws', 'd'].includes(last)) return undefined;
  const method = parts.length > 1 && NITRO_METHODS.has(last) ? parts.pop()!.toUpperCase() : undefined;
  return { name: parts.join('.'), ...(method ? { method } : {}) };
}

/**
 * Nuxt's server routes, which are Nitro's: `server/api/**` under `/api`,
 * `server/routes/**` under `/`. A module's own `runtime/server` is not read
 * by place: the module registers what is in it by name. The default export
 * answers, when it is made as h3's handlers are: by a function that defines
 * a handler, or one that takes the request as `event`.
 */
const nitro: Convention = {
  framework: 'nuxt',
  place(path) {
    for (const [root, prefix] of NITRO_ROOTS) {
      const at = under(path, root);
      if (!at || at.before.includes('runtime') || !CODE_FILE.test(at.rest.at(-1)!)) continue;
      const named = nitroName(at.rest.at(-1)!);
      if (!named) return undefined;
      const folders = at.rest.slice(0, -1).filter((f) => !/^\(.*\)$/.test(f));
      return { url: urlOf([...prefix, ...folders, ...(named.name === 'index' ? [] : [named.name])]), root: rootOf(at.before, root), ...(named.method ? { method: named.method } : {}) };
    }
    return undefined;
  },
  answers(module, place) {
    const made = module.default;
    const isHandler = made !== undefined && (made.takesEvent || (made.madeBy === 'call' && /handler$/i.test(made.callee ?? '')));
    return isHandler ? [{ method: place.method ?? 'ALL', loc: made.loc, ...(made.handler ? { handler: made.handler } : {}) }] : [];
  },
};

/** Astro's endpoints: a `.ts` or `.js` module under `src/pages` that exports a function named for a method, or `ALL`. A name that starts with `_` is not routed. */
const astro: Convention = {
  framework: 'astro',
  place(path) {
    const at = under(path, 'src/pages');
    const file = at?.rest.at(-1);
    if (!at || !file || !/\.[cm]?[jt]s$/.test(file) || isDeclarations(file) || at.rest.some((p) => p.startsWith('_'))) return undefined;
    const name = file.replace(/\.[cm]?[jt]s$/, '');
    return { url: urlOf([...at.rest.slice(0, -1), ...(name === 'index' ? [] : [name])]), root: rootOf(at.before, 'src/pages') };
  },
  answers: byMethodName(new Set([...METHODS, 'ALL'])),
};

/** The folders of a route under `src/routes` that are in its URL: a group `(name)` is not, and a parameter's matcher is not written (`[id=integer]` is `[id]`). */
const svelteFolders = (folders: readonly string[]): string[] => folders.filter((f) => !/^\(.*\)$/.test(f)).map((f) => f.replace(/=[^\]]*\]/g, ']'));

/** A SvelteKit route's file, by its name: the folders above it under `src/routes` are its URL. */
const sveltePlace = (file: RegExp) => (path: string): Place | undefined => {
  const at = under(path, 'src/routes');
  return at && file.test(at.rest.at(-1)!) ? { url: urlOf(svelteFolders(at.rest.slice(0, -1))), root: rootOf(at.before, 'src/routes') } : undefined;
};

/** The exports a convention names for what they do, each with the method it answers. */
const byRole = (roles: ReadonlyArray<readonly [string, string]>) => (module: RouteModuleFact): Answer[] =>
  roles.flatMap(([name, method]) => module.exports.filter((e) => e.name === name).map((e) => answering(e, method)));

/** SvelteKit's endpoints: a `+server` module answers with the functions it names for a method, and with `fallback` for the rest. */
const svelteServer: Convention = {
  framework: 'sveltekit',
  place: sveltePlace(/^\+server\.[cm]?[jt]s$/),
  answers: (module) => [...byMethodName(METHODS)(module), ...byRole([['fallback', 'ALL']])(module)],
};

/** SvelteKit's pages: a `+page.server` module answers GET with its `load` and a form's POST with its `actions`. A layout's `load` is no route of its own. */
const sveltePage: Convention = {
  framework: 'sveltekit',
  place: sveltePlace(/^\+page\.server\.[cm]?[jt]s$/),
  answers: byRole([['load', 'GET'], ['actions', 'POST']]),
};

/**
 * SolidStart's API routes: a module under `src/routes` that exports a
 * function named for a method. What a name holds in parentheses is not in
 * the URL (a group `(admin)`, `users(details)`), nor is `index`.
 */
const solidStart: Convention = {
  framework: 'solid-start',
  place(path) {
    const at = under(path, 'src/routes');
    const file = at?.rest.at(-1);
    if (!at || !file || !CODE_FILE.test(file) || isDeclarations(file) || file.startsWith('+') || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) return undefined;
    const segments = [...at.rest.slice(0, -1), withoutExtension(file)].map((s) => s.replace(/\([^)]*\)/g, '')).filter((s) => s !== '');
    return { url: urlOf(segments.at(-1) === 'index' ? segments.slice(0, -1) : segments), root: rootOf(at.before, 'src/routes') };
  },
  answers: byMethodName(METHODS),
};

/** A character of a route file's name, and whether the name escapes it (`[.]`). */
interface Written { ch: string; literal: boolean }

/** A route file's name as its segments: a `.` parts them, and `[…]` holds what is meant as written. */
function segmentsOf(name: string): Written[][] {
  const segments: Written[][] = [[]];
  let literal = false;
  for (const ch of name) {
    if (ch === '[' && !literal) literal = true;
    else if (ch === ']' && literal) literal = false;
    else if (ch === '.' && !literal) segments.push([]);
    else segments.at(-1)!.push({ ch, literal });
  }
  return segments.filter((s) => s.length > 0);
}

const says = (segment: readonly Written[], at: number, ch: string): boolean => {
  const written = segment.at(at);
  return written !== undefined && !written.literal && written.ch === ch;
};
const spelled = (segment: readonly Written[]): string => segment.map((w) => w.ch).join('');
/** Whether a segment is a name the convention reads (`route`, `index`), written plainly. */
const named = (segment: readonly Written[] | undefined, ...names: string[]): boolean => segment !== undefined && !segment.some((w) => w.literal) && names.includes(spelled(segment));

/**
 * The URL segment a part of a Remix route file's name gives: none for a
 * pathless one (`_auth`), the name without its trailing `_` (`concerts_`),
 * `:city` for `$city`, `*` for `$`, and a `?` after an optional one
 * (`($lang)`).
 */
function remixSegment(segment: readonly Written[]): string {
  if (says(segment, 0, '_')) return '';
  let s = says(segment, -1, '_') ? segment.slice(0, -1) : segment;
  const optional = says(s, 0, '(') && says(s, -1, ')');
  if (optional) s = s.slice(1, -1);
  const text = says(s, 0, '$') ? (s.length === 1 ? '*' : `:${spelled(s.slice(1))}`) : spelled(s);
  return text === '' ? '' : `${text}${optional ? '?' : ''}`;
}

/**
 * Remix, and React Router's routes read from their files: a module under
 * `app/routes`, its `loader` answering GET and its `action` every other
 * method. One reading for the conventions in use: a `.` or a folder parts
 * the URL's segments, a folder's `route` or `index` module is the folder's
 * route, a folder's trailing `+` is not in the URL, and what starts with `+`
 * is kept beside the routes. A module with no URL of its own (a pathless
 * layout) is not a route, nor is one named `.server` or `.client`.
 */
const remix: Convention = {
  framework: 'remix',
  place(path) {
    const at = under(path, 'app/routes');
    if (!at || !CODE_FILE.test(at.rest.at(-1)!) || isDeclarations(at.rest.at(-1)!) || at.rest.some((p) => p.startsWith('+'))) return undefined;
    const folders = at.rest.slice(0, -1).map((f) => f.replace(/\+$/, ''));
    const segments = [...folders, withoutExtension(at.rest.at(-1)!)].flatMap(segmentsOf);
    if (segments.length === 0 || named(segments.at(-1), 'server', 'client')) return undefined;
    if (folders.length > 0 && named(segments.at(-1), 'route')) segments.pop();
    const index = named(segments.at(-1), 'index', '_index');
    if (named(segments.at(-1), 'index')) segments.pop();
    const url = segments.map(remixSegment).filter((s) => s !== '');
    return url.length === 0 && !index ? undefined : { url: urlOf(url), root: rootOf(at.before, 'app/routes') };
  },
  answers: (module) => remixAnswers(module),
};

/** A Remix route module's handlers: its `loader` answers GET, its `action` whatever else reaches the route. */
const remixAnswers = byRole([['loader', 'GET'], ['action', 'ALL']]);

/**
 * File names that say whose a directory of routes is, where two frameworks
 * read a directory of the same name: SvelteKit's routes are its `+` files
 * and nothing else under `src/routes`, so a module beside them that exports
 * a function named for a method is not SolidStart's route.
 */
const SAYS_WHOSE: ReadonlyArray<{ root: string; file: RegExp; framework: HttpFramework }> = [
  { root: 'src/routes', file: /^\+(page|layout|server|error)[.@]/, framework: 'sveltekit' },
];

/** The directories of routes a file's name says are one framework's, by their path in the repository. */
function claimedRoots(files: readonly string[], packageDirOf: (path: string) => string | undefined): Map<string, HttpFramework> {
  const claimed = new Map<string, HttpFramework>();
  for (const file of files) {
    const name = file.slice(file.lastIndexOf('/') + 1);
    for (const says of SAYS_WHOSE) {
      if (!says.file.test(name)) continue;
      const packageDir = packageDirOf(file) ?? '';
      const at = under(packageDir === '' ? file : file.slice(packageDir.length + 1), says.root);
      if (at) claimed.set(inDir(packageDir, rootOf(at.before, says.root)), says.framework);
    }
  }
  return claimed;
}

/** The conventions read, in the order a module is offered to them: the first that names its place and finds a handler in it is the module's. */
const CONVENTIONS: readonly Convention[] = [nextApp, nextPages, nitro, astro, remix, svelteServer, sveltePage, solidStart];

/**
 * What a project built with each framework declares among its dependencies,
 * as `frameworkOfPackage` names it. A file's place is a framework's
 * convention only in such a project: an Express application keeps its
 * routers under `server/routes` too, and one of them is not Nuxt's route
 * for taking an `event` somewhere in it.
 */
const DECLARED_AS: Readonly<Partial<Record<HttpFramework, readonly string[]>>> = {
  nextjs: ['next'], nuxt: ['nuxt', 'nitro'], astro: ['astro'], remix: ['remix', 'react-router'], sveltekit: ['sveltekit'], 'solid-start': ['solid-start'],
};

// ── The join ─────────────────────────────────────────────────────────────

const dirOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const inDir = (dir: string, path: string): string => (dir === '' ? path : `${dir}/${path}`);

/** The path a listed module names, from the directory of the configuration that lists it. */
function listedModule(config: RouteConfigFact, module: string): string {
  const parts: string[] = [];
  for (const part of inDir(dirOf(config.file), module).split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/** What answers a route: the function, where it is written, and what its module does with the request's body. */
interface Answered {
  handler?: string;
  at: FactLocation;
  /** It is written in another module than the one whose place names the route. */
  elsewhere: boolean;
  readsBody: Presence;
  hasValidation: boolean;
  handsBodyTo?: HandedTo[];
}

/** The endpoints being made of route modules: each handler read where it is written. */
class PlacedEndpoints {
  readonly endpoints: EndpointFact[] = [];
  private readonly byFile: Map<string, RouteModuleFact>;
  /** Where a module passes an export on from: the file a re-export's specifier is. */
  private readonly passedOnFrom: Map<string, string>;

  constructor(modules: readonly RouteModuleFact[], imports: readonly ImportFact[]) {
    this.byFile = new Map(modules.map((m) => [m.file, m]));
    this.passedOnFrom = new Map(imports.filter((i) => i.reexport && i.resolved).map((i) => [`${i.file}\n${i.specifier}`, i.resolved!]));
  }

  module(file: string): RouteModuleFact | undefined {
    return this.byFile.get(file);
  }

  private answered(module: RouteModuleFact, answer: Answer): Answered {
    // What a handler does with the body: its own reading in a module of several handlers, else the module's
    const bodyBy = (written: { body?: BodyReading }, of: RouteModuleFact): BodyReading => {
      const { readsBody, hasValidation, handsBodyTo: handed } = written.body ?? of;
      return { readsBody, hasValidation, ...(handed ? { handsBodyTo: handed } : {}) };
    };
    if (!answer.from) return { ...(answer.handler ? { handler: answer.handler } : {}), at: answer.loc, elsewhere: false, ...bodyBy(answer, module) };
    const source = this.byFile.get(this.passedOnFrom.get(`${module.file}\n${answer.from.specifier}`) ?? '');
    const written = source?.exports.find((e) => e.name === answer.from!.name && !e.from);
    if (!source || !written) return { at: answer.loc, elsewhere: false, readsBody: 'unknown', hasValidation: false };
    return { ...(written.handler ? { handler: written.handler } : {}), at: written.loc, elsewhere: true, ...bodyBy(written, source) };
  }

  /** A route a module answers: located where a list names it when one does, else at the export. */
  add(module: RouteModuleFact, framework: HttpFramework, url: string, answer: Answer, listedAt?: FactLocation): void {
    const by = this.answered(module, answer);
    this.endpoints.push({
      id: stableId('endpoint', module.file, answer.method, url),
      method: answer.method,
      path: url,
      framework,
      loc: listedAt ?? answer.loc,
      ...(by.handler ? { handler: by.handler } : {}),
      ...(listedAt || by.elsewhere ? { handlerLoc: by.at } : {}),
      hasValidation: by.hasValidation,
      readsBody: by.readsBody,
      ...(by.handsBodyTo ? { bodyHandedTo: by.handsBodyTo } : {}),
    });
  }
}

/** The routes configurations list, added; the modules they name are returned, to be read by no place. */
function addListed(configs: readonly RouteConfigFact[], into: PlacedEndpoints): Set<string> {
  const listed = new Set<string>();
  for (const config of configs) {
    for (const route of config.listed) {
      const module = into.module(listedModule(config, route.module));
      if (!module) continue;
      listed.add(module.file);
      for (const answer of remixAnswers(module)) into.add(module, 'remix', route.url, answer, route.loc);
    }
  }
  return listed;
}

/** Whose the directories of routes are, where that is known: listed by a configuration alone, or one framework's by its files' names. */
interface Roots {
  listedOnly: ReadonlySet<string>;
  claimed: ReadonlyMap<string, HttpFramework>;
  /** The frameworks the manifests above a file declare; undefined when no manifest is above it, and nothing says what the project is built with. */
  declaredFor: (file: string) => ReadonlySet<string> | undefined;
}

/** The route a module's place names, by the first convention that names it and finds a handler in the module. */
function addPlaced(module: RouteModuleFact, packageDir: string, roots: Roots, into: PlacedEndpoints): void {
  const path = packageDir === '' ? module.file : module.file.slice(packageDir.length + 1);
  const declared = roots.declaredFor(module.file);
  for (const convention of CONVENTIONS) {
    const place = convention.place(path);
    const root = place ? inDir(packageDir, place.root) : '';
    if (!place || roots.listedOnly.has(root) || (roots.claimed.get(root) ?? convention.framework) !== convention.framework) continue;
    if (declared && !(DECLARED_AS[convention.framework] ?? []).some((framework) => declared.has(framework))) continue;
    const answers = convention.answers(module, place);
    if (answers.length === 0) continue;
    for (const answer of answers) into.add(module, convention.framework, place.url, answer);
    return;
  }
}

/**
 * The endpoints of the routes a project names by placing files, and of
 * those a route configuration lists. A file's place is read from the
 * package it is in, so a directory that happens to be called `app` above
 * the package is not the router's. Where a configuration lists an
 * application's routes and does not read their places, a module under its
 * `routes` directory is a route only when the list names it. A handler a
 * module passes on from another (`export { action } from './editor.server'`)
 * is read where it is written. `files` are the repository's, by path: some
 * say by their names whose a directory of routes is. A convention is read
 * only where a manifest above the file declares its framework, or where no
 * manifest is above it at all.
 */
export function placedRoutes(
  modules: readonly RouteModuleFact[],
  configs: readonly RouteConfigFact[],
  imports: readonly ImportFact[],
  project: { files: readonly string[]; packageDirOf: (path: string) => string | undefined; frameworksDeclaredFor?: (file: string) => ReadonlySet<string> | undefined },
): EndpointFact[] {
  const into = new PlacedEndpoints(modules, imports);
  const listed = addListed(configs, into);
  const roots: Roots = {
    // The directories whose routes a configuration lists without reading their places
    listedOnly: new Set(configs.filter((c) => !c.byPlace).map((c) => inDir(dirOf(c.file), 'routes'))),
    claimed: claimedRoots(project.files, project.packageDirOf),
    // Without the manifests, nothing says what the project is built with: a place is read as the convention it could be
    declaredFor: project.frameworksDeclaredFor ?? (() => undefined),
  };
  for (const module of modules) if (!listed.has(module.file)) addPlaced(module, project.packageDirOf(module.file) ?? '', roots, into);
  return into.endpoints;
}
