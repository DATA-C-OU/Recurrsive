/**
 * The routes a Python file registers, and where it gives its routers their
 * addresses: by a decorator on a function or a class, by a call that takes the
 * path and what answers it, or in a list of patterns and handlers
 * (Tornado). Each way is a row of ./python-route-tables.ts: what it is
 * called, and where it takes what. ./class-routes.ts finds the methods of the classes that
 * answer, and ./mounted-routes.ts joins the addresses across files.
 */

import type { AddressTextFact, EndpointFact, FactLocation, HttpFramework, RequestHookFact, RouterFact, RouterMountFact, SymbolFact } from '@recurrsive/core';
import { stableId } from '@recurrsive/core';
import { regexAsPath } from './python-django.js';
import { bodyUse, MENTIONS_REQUEST } from './python-input.js';
import { armOf, chainOf, functionAround, keywordArguments, lastName, parameterNames, positional, pythonCodeText, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { addRouteFor, ADD_ROUTE, AIOHTTP, CLASS_DECORATORS, EXPOSES, FRAMEWORKS, makerNamed, METHOD, MOUNTS, NAMED_FOR_CLASS, ON_APPLICATIONS_ROUTER, ON_CLASS, ON_FUNCTION, ON_ROUTER, ROUTER_NAME, ROUTING, type Makes, type Mounts, type Registers } from './python-route-tables.js';
import { handedParameters, isPlain, type Declared } from './python-types.js';

/** What the reader of a file gives its routes' reader, and what is recorded. */
export interface RoutesOf {
  path: string;
  /** What the file's top level gives a name. */
  declared: Declared;
  /** The module each name was imported from, as the walk learns them. */
  importedFrom: ReadonlyMap<string, string>;
  loc: (node: SyntaxNode) => FactLocation;
  out: { endpoints: EndpointFact[]; requestHooks: RequestHookFact[]; routers: RouterFact[]; mounts: RouterMountFact[]; addressTexts: AddressTextFact[]; frameworks: Set<string> };
}

/** Where a definition or a call stands: the class around it, and its qualified name. */
export interface ClassAround { node: SyntaxNode; name: string }

/** Whether a route or a router is made with `include_in_schema=False`: FastAPI leaves it out of the description it builds. */
const saysNotInSchema = (call: SyntaxNode): boolean => keywordArguments(call).get('include_in_schema')?.text === 'False';
/** Whether a route is, or says as Flask-RESTX's do that it has no documentation (`doc=False`). */
const isLeftOut = (route: SyntaxNode): boolean => saysNotInSchema(route) || keywordArguments(route).get('doc')?.text === 'False';

/** Classes made from one another are followed this many deep for what they keep. */
const MOST_BASES = 5;

/** A decorator that checks what a function is sent, by what it is called or given. */
const CHECKS_ABOVE = /valid|schema|marshmallow|pydantic|\buse_(?:kw)?args\b|\barguments\b/i;
/** A text kept for addresses is no longer than this. */
const LONGEST_ADDRESS = 100;

export class PythonRoutes {
  /** The applications, routers and lists of routes the file makes, by name: where each is made, what its routes' paths start with, and whether they are in the API's description. */
  private readonly routers = new Map<string, { line: number; prefix: string; hidden: boolean }>();

  constructor(private readonly file: RoutesOf) {}

  // ── What the file makes ──────────────────────────────────────────────────

  /** An application or a router (`users = APIRouter(prefix="/users")`, `self.app = FastAPI()`), and a text kept for addresses (`API_V1 = "/api/v1"`). */
  assigned(n: SyntaxNode, around: ClassAround | undefined, atTop: boolean): void {
    const left = n.childForFieldName('left');
    const made = n.childForFieldName('right');
    if (!left || !made) return;
    const text = strValue(made);
    if (text !== undefined) {
      const name = atTop ? left.text : left.type === 'identifier' && around && isInBodyOf(n, around.node) ? `${around.name}.${left.text}` : undefined;
      if (name !== undefined && text.startsWith('/') && text.length <= LONGEST_ADDRESS) this.file.out.addressTexts.push({ name, text, loc: this.file.loc(n) });
      return;
    }
    const how = made.type === 'call' ? this.makes(made.childForFieldName('function')!) : undefined;
    if (!how) return;
    const name = this.nameOf(left.text, around, n);
    const kw = keywordArguments(made);
    const [first] = positional(made);
    const given = how.prefix.map((keyword) => kw.get(keyword)).find((value) => value !== undefined);
    const named = how.named && !given ? strValue(first ?? kw.get('name')) : undefined;
    this.keep(name, n, named === undefined ? strValue(given) ?? '' : `/${named}`, saysNotInSchema(made));
    const on = how.onto === 'object' ? made.childForFieldName('function')?.childForFieldName('object') : how.onto === 'argument' ? first ?? kw.get('app') : undefined;
    if (on) this.puts(name, on, around, n);
  }

  /** A router made on another: it answers there from then on. */
  private puts(name: string, on: SyntaxNode, around: ClassAround | undefined, at: SyntaxNode): void {
    const onto = this.routerWritten(unwrapped(on), around, at);
    if (onto !== undefined) this.file.out.mounts.push({ router: this.routerNamed(name), onto: this.routerNamed(onto), prefix: '', loc: this.file.loc(at) });
  }

  /** How what a call calls makes a router, when it does: by its name, on a router where it is a method of one. */
  private makes(callee: SyntaxNode): Makes | undefined {
    const how = makerNamed(lastName(callee) ?? '');
    if (how?.onto !== 'object') return how;
    const on = callee.childForFieldName('object')?.text ?? '';
    return this.routers.has(on) || ROUTER_NAME.test(on) ? how : undefined;
  }

  /** The module the first name of a chain was imported from. */
  private moduleOf(chain: SyntaxNode): string {
    return this.file.importedFrom.get(chainOf(chain)?.split('.', 1)[0] ?? '') ?? '';
  }

  private keep(name: string, at: SyntaxNode, written = '', hidden = false): void {
    const loc = this.file.loc(at);
    const prefix = written.replace(/\/+$/, '');
    this.routers.set(name, { line: loc.line, prefix, hidden });
    this.file.out.routers.push({ router: `${name}@${loc.line}`, known: [name], ...(prefix !== '' ? { prefix } : {}), loc });
  }

  /** A router's name in its file, where a node writes it: what an object keeps under `self` is its class's, and what a function is handed is that function's. */
  private nameOf(written: string, around: ClassAround | undefined, at?: SyntaxNode): string {
    if (written.startsWith('self.')) return around ? `${around.name}.${written.slice(5)}` : written;
    for (let fn = at && functionAround(at); fn?.parent; fn = functionAround(fn)) {
      if (fn.type !== 'function_definition') continue;
      const { line } = this.file.loc(fn);
      // One the function makes under the name it was handed takes its place
      if (parameterNames(fn).includes(written)) return (this.routers.get(written)?.line ?? 0) > line ? written : `${written}@${line}`;
    }
    return written;
  }

  /** As {@link EndpointFact.router} names one: with the line it is made at, when the file makes it. */
  private routerNamed(name: string): string {
    const line = this.routers.get(name)?.line;
    return line === undefined ? name : `${name}@${line}`;
  }

  // ── Routes ───────────────────────────────────────────────────────────────

  /** The endpoints the decorators of a function or a class declare. */
  decorated(definition: SyntaxNode, decorated: SyntaxNode, q: string, around: ClassAround | undefined): void {
    for (const d of decorated.namedChildren) {
      const call = d.type === 'decorator' ? d.namedChildren[0] : undefined;
      if (call?.type !== 'call') continue;
      const paths = positional(call).map(strValue);
      const own = paths.slice(0, paths.includes(undefined) ? paths.indexOf(undefined) : undefined);
      const by = own.length > 0 ? this.declares(definition, call, q, around) : undefined;
      if (by) for (const path of own) this.add({ ...by, call: d, route: `${by.base ?? ''}${path}`, hidden: isLeftOut(call), id: definition });
    }
  }

  /** What a decorator that takes a path declares: a class's route, a function's, or a view's of the class around it. */
  private declares(definition: SyntaxNode, call: SyntaxNode, q: string, around: ClassAround | undefined): Declares | undefined {
    const callee = call.childForFieldName('function')?.text ?? '';
    if (definition.type === 'class_definition') {
      const [, on, verb] = ON_CLASS.exec(callee) ?? [];
      return on === undefined || !strValue(positional(call)[0])!.startsWith('/') ? undefined
        : { methods: ['ALL'], router: this.nameOf(on, around, definition), handler: { handlerClass: q }, of: CLASS_DECORATORS[verb!]! };
    }
    const handler = { handler: `${this.file.path}#${q}`, fn: definition };
    if (callee === 'expose' && around && EXPOSES.test(this.file.importedFrom.get('expose') ?? '')) {
      return { methods: methodsListed(call), base: this.viewBase(around), router: around.name, handler };
    }
    const [, on, verb] = ON_FUNCTION.exec(callee) ?? [];
    if (on === undefined) return undefined;
    // A router the file makes takes any name; one it is given, a name that says it is one
    const router = this.nameOf(on, around, definition);
    if (!this.routers.has(router) && !ROUTER_NAME.test(on.replace('self.', ''))) return undefined;
    return { methods: verb === 'route' || verb === 'api_route' ? methodsListed(call) : [verb!.toUpperCase()], router, handler };
  }

  /** A call: a route it registers, or a router it gives an address. */
  call(call: SyntaxNode, around: ClassAround | undefined): void {
    const callee = call.childForFieldName('function')!;
    const name = lastName(callee) ?? '';
    const on = callee.type === 'attribute' ? callee.childForFieldName('object')! : undefined;
    const how = on && MOUNTS.get(name);
    if (how) return this.mounted(call, how, on, around);
    const listed = this.listing(callee, name);
    if (listed === 'Mount') return this.mountedInList(call, around);
    if (listed) return this.registered(call, listed, this.listAround(call), around);
    const onRouter = on && this.onRouter(on, name, call);
    // aiohttp registers on an application's router (`app.router.add_get`), which is the application's; `self.router` is one of its own
    if (onRouter) this.registered(call, onRouter, { router: this.nameOf(/^self\.router$/.test(on.text) ? on.text : on.text.replace(/\.router$/, ''), around, call), prefix: '' }, around);
  }

  /** What a method of an application registers: by its name, and `add_route` by which of its arguments is the path. */
  private onRouter(on: SyntaxNode, name: string, call: SyntaxNode): Registers | undefined {
    if (name === 'add_route') {
      const first = strValue(positional(call)[0]);
      return first !== undefined && METHOD.test(first) ? addRouteFor(first) : ADD_ROUTE;
    }
    return ON_ROUTER.get(name) ?? (/(^|\.)router$/.test(on.text) ? ON_APPLICATIONS_ROUTER.get(name) : undefined);
  }

  /** What a routing module gives to make a route of (`Route("/x", x)`, `web.get("/x", x)`), told by the module it comes from. */
  private listing(callee: SyntaxNode, name: string): Registers | 'Mount' | undefined {
    const module = this.moduleOf(callee);
    if (/^(starlette|fastapi)\b/.test(module)) return name === 'Mount' ? 'Mount' : ROUTING.get(name);
    return module === 'aiohttp' && /^web\.\w+$/.test(callee.text) ? AIOHTTP.get(name) : undefined;
  }

  /** The list of routes a route is written in: under which name it is kept, or, under none, by its line; and the prefix of what mounts it in place. */
  private listAround(route: SyntaxNode): { router?: string; prefix: string } {
    let prefix = '';
    let list: SyntaxNode | undefined;
    for (let at = route.parent; at; at = at.parent) {
      if (at.type === 'function_definition' || at.type === 'class_definition') break;
      if (at.type === 'list') list = at;
      if (at.type === 'assignment') {
        const name = at.childForFieldName('left')!.text;
        if (this.routers.get(name)?.line !== this.file.loc(at).line) this.keep(name, at);
        return { router: name, prefix };
      }
      if (at.type === 'call' && this.listing(at.childForFieldName('function')!, lastName(at.childForFieldName('function')!) ?? '') === 'Mount') prefix = `${strValue(positional(at)[0] ?? keywordArguments(at).get('path')) ?? ''}${prefix}`;
    }
    return { ...(list ? { router: `@${this.file.loc(list).line}` } : {}), prefix };
  }

  private registered(call: SyntaxNode, how: Registers, within: { router?: string; prefix: string }, around: ClassAround | undefined): void {
    const args = positional(call);
    const kw = keywordArguments(call);
    const answers = args[how.handler] ?? kw.get(how.handlerNamed);
    // A text answers nothing: Pyramid's `add_route` takes the name of a route and its path
    if (!answers || strValue(answers) !== undefined) return;
    const paths = (how.several ? args.slice(how.path) : [args[how.path] ?? kw.get(how.pathNamed)]).map(strValue).filter((path) => path !== undefined && (how.anyStart || /^(\/|$)/.test(path)));
    const handler = this.handlerOf(answers, around);
    if (paths.length === 0 || (how.byClass && handler.handlerClass === undefined)) return;
    if (how.connection) {
      if (handler.handler !== undefined) this.file.out.requestHooks.push({ hook: call.text.split('\n')[0]!.slice(0, 80), handler: handler.handler, loc: this.file.loc(call) });
      return;
    }
    // A class answers by the methods it has, whatever the route lists
    const methods = how.method !== undefined ? [how.method] : handler.handlerClass !== undefined && !kw.get('methods') ? ['ALL'] : methodsListed(call);
    for (const own of paths) this.add({ call, methods, route: `${within.prefix}${own}`, router: within.router, hidden: isLeftOut(call), handler, id: call, of: how.of });
  }

  /** Tornado's `(r"/orders/([0-9]+)", OrderHandler)`, one of a list of them. */
  listed(tuple: SyntaxNode): void {
    if (tuple.parent?.type !== 'list' || this.framework() !== 'tornado') return;
    const [first, second] = tuple.namedChildren;
    const pattern = strValue(first);
    const name = second && chainOf(second);
    if (pattern === undefined || name === undefined || !/^\^?(\(\?:)?\//.test(pattern) || !/^[A-Z]/.test(lastName(second!) ?? '')) return;
    const route = regexAsPath(pattern);
    const { router } = this.listAround(tuple);
    this.add({ call: tuple, methods: ['ALL'], route, router, pattern: route !== pattern ? pattern : undefined, handler: { handlerClass: name }, id: tuple });
  }

  /** What answers a route, as the call names it: a function, a method of the object's own, or a class by the methods it has. */
  private handlerOf(e: SyntaxNode, around: ClassAround | undefined): Answer {
    const x = unwrapped(e);
    if (x.type === 'call') {
      const made = x.childForFieldName('function')!;
      if (lastName(made) === 'as_view') return { handlerClass: chainOf(made.childForFieldName('object')!) ?? '' };
      // An object of a class: Falcon's `add_route("/orders", Orders(store))`
      if (/^[A-Z]/.test(lastName(made) ?? '')) return { handlerClass: chainOf(made)! };
      // A view in the hands of what checks who asks: `login_required(profile)`
      const [inner] = positional(x);
      const isView = inner && (inner.type === 'identifier' || inner.type === 'attribute') && this.file.declared(chainOf(inner) ?? '')?.type !== 'call';
      return isView ? this.handlerOf(inner, around) : {};
    }
    const name = chainOf(x);
    if (name === undefined || name.startsWith('.')) return {};
    if (name.startsWith('this.')) {
      const method = name.slice(5);
      if (!around || method.includes('.')) return {};
      const fn = methodsOf(around.node).get(method);
      return { handler: `${this.file.path}#${around.name}.${method}`, ...(fn ? { fn } : {}) };
    }
    const declared = this.file.declared(name);
    // `orders = Orders(store)`: what the name holds
    if (declared?.type === 'call') return this.handlerOf(declared, around);
    if (declared?.type === 'class_definition' || (!declared && /^[A-Z]/.test(lastName(x) ?? ''))) return { handlerClass: name };
    return { handler: name, ...(declared?.type === 'function_definition' ? { fn: declared } : {}) };
  }

  private add({ call, methods, route, router, hidden, pattern, handler, id, of }: Registered): void {
    const { path, out, declared } = this.file;
    const made = router === undefined ? undefined : this.routers.get(router);
    const at = `${made?.prefix ?? ''}${route}`;
    const imported = this.framework();
    const framework = imported === 'unknown' ? of ?? imported : imported;
    const arm = armOf(call);
    const { fn } = handler;
    // FastAPI fills every parameter from the request but those that say otherwise
    const inputs = fn && framework === 'fastapi' ? handedParameters(fn).flatMap((p, i) => (isPlain(p, declared) ? [] : [i])) : [];
    for (const method of methods) {
      out.endpoints.push({
        id: stableId('endpoint', path, method, at, id.startIndex), method, path: at, framework, loc: this.file.loc(call),
        ...(handler.handler !== undefined ? { handler: handler.handler } : {}), ...(handler.handlerClass !== undefined ? { handlerClass: handler.handlerClass } : {}),
        ...(router !== undefined ? { router: this.routerNamed(router) } : {}), ...(arm !== undefined ? { arm } : {}), ...(pattern !== undefined ? { pattern } : {}),
        ...(hidden || made?.hidden ? { hidden: true } : {}), ...(inputs.length > 0 ? { inputParameters: inputs } : {}),
        // What answers it is read with it once every file is (./handlers.ts)
        readsBody: 'unknown',
        hasValidation: false,
      });
    }
    if (framework !== 'unknown') out.frameworks.add(framework);
  }

  /** What a function does with the body of a request, when it takes something from one. */
  takesBody(fn: SyntaxNode): Pick<SymbolFact, 'takesBody'> {
    const isFastApi = this.framework() === 'fastapi';
    const params = isFastApi ? fn.childForFieldName('parameters')?.text ?? '' : '';
    if (params === '' && !MENTIONS_REQUEST.test(fn.text)) return {};
    const { reads, checks } = bodyUse(pythonCodeText(fn.childForFieldName('body') ?? fn), params);
    if (!reads) return {};
    // What is written above a function may check what it is sent (`@api.validate(schema)`, `@blp.arguments(PetSchema)`); in FastAPI it says what is answered
    const above = !isFastApi && fn.parent?.type === 'decorated_definition' ? fn.parent.namedChildren.filter((d) => d.type === 'decorator') : [];
    return { takesBody: { checked: checks || above.some((d) => CHECKS_ABOVE.test(pythonCodeText(d))) } };
  }

  /** The framework a file's routes are registered with, by what it imports. */
  private framework(): HttpFramework {
    const modules = new Set([...this.file.importedFrom.values()].map((m) => m.split(/[._]/, 1)[0]!));
    return FRAMEWORKS.find((f) => modules.has(f)) ?? 'unknown';
  }

  /**
   * Where Flask-AppBuilder puts a view's routes: at the `route_base` of its
   * class or of one it is made from in the file; an API's, at
   * `/api/<version>/<resource_name>`; and, where neither is given down to a
   * class of its own, at the name of the class.
   */
  private viewBase({ node, name }: ClassAround): string {
    const kept = new Map<string, string>();
    let base = '';
    for (let cls: SyntaxNode | undefined = node, deep = 0; cls && deep < MOST_BASES; deep++) {
      for (const [field, text] of textsKept(cls)) if (!kept.has(field)) kept.set(field, text);
      const made = cls.childForFieldName('superclasses')?.namedChildren[0];
      base = made ? chainOf(made) ?? '' : '';
      const above = this.file.declared(base);
      cls = above?.type === 'class_definition' ? above : undefined;
    }
    const given = kept.get('route_base');
    if (given !== undefined) return given;
    const own = /^flask_appbuilder\b/.test(this.file.importedFrom.get(base) ?? '') ? NAMED_FOR_CLASS.exec(base) : null;
    const resource = kept.get('resource_name') ?? (own ? name.slice(name.lastIndexOf('.') + 1) : undefined);
    if (resource === undefined) return '';
    return `${own?.[1] === 'View' ? '' : `/api/${kept.get('version') ?? 'v1'}`}/${resource.toLowerCase()}`;
  }

  // ── Addresses ────────────────────────────────────────────────────────────

  /** `app.include_router(users, prefix="/users")`, `app.register_blueprint(users, url_prefix="/users")`, `app.mount("/users", users)`, `api.init_app(app)`. */
  private mounted(call: SyntaxNode, how: Mounts, on: SyntaxNode, around: ClassAround | undefined): void {
    const args = positional(call);
    const kw = keywordArguments(call);
    const [written, onto] = [how.router, how.onto].map((at) => {
      const router = at === 'object' ? on : args[at] ?? kw.get(how.named);
      return router && this.routerWritten(unwrapped(router), around, call);
    });
    if (written === undefined || onto === undefined) return;
    const given = kw.get(how.prefix) ?? args[how.at];
    const isGiven = given !== undefined && given.type !== 'none';
    this.file.out.mounts.push({ router: this.routerNamed(written), onto: this.routerNamed(onto), ...(isGiven ? prefixAs(given) : { prefix: '' }), ...(how.replaces && isGiven ? { replaces: true as const } : {}), loc: this.file.loc(call) });
  }

  /** `Mount("/admin", app=admin)`, `Mount("/users", routes=user_routes)`: in a list, or on its own. */
  private mountedInList(call: SyntaxNode, around: ClassAround | undefined): void {
    const args = positional(call);
    const kw = keywordArguments(call);
    const router = args[1] ?? kw.get('app') ?? kw.get('routes');
    const written = router && this.routerWritten(unwrapped(router), around, call);
    const at = args[0] ?? kw.get('path');
    if (written === undefined || !at) return;
    const within = this.listAround(call);
    const { prefix, prefixParts } = prefixAs(at);
    this.file.out.mounts.push({
      router: this.routerNamed(written), onto: within.router === undefined ? '' : this.routerNamed(within.router),
      ...(prefix !== undefined ? { prefix: `${within.prefix}${prefix}` } : prefixParts ? { prefixParts: [within.prefix, ...prefixParts] } : {}), loc: this.file.loc(call),
    });
  }

  private routerWritten(e: SyntaxNode, around: ClassAround | undefined, at: SyntaxNode): string | undefined {
    const name = chainOf(e);
    if (name === undefined || name.startsWith('.')) return undefined;
    return this.nameOf(name.replace(/^this\./, 'self.'), around, at);
  }
}

interface Answer { handler?: string; handlerClass?: string; fn?: SyntaxNode }
interface Registered {
  /** What registers it, which is where it is. */
  call: SyntaxNode;
  methods: readonly string[];
  route: string;
  router?: string | undefined;
  hidden?: boolean;
  pattern?: string | undefined;
  handler: Answer;
  /** What tells it from another of the same method and path. */
  id: SyntaxNode;
  /** The framework the call is of, where the file's imports name none. */
  of?: HttpFramework | undefined;
}
/** What a decorator says of the route it declares, and the address its path is under. */
type Declares = Pick<Registered, 'methods' | 'router' | 'handler' | 'of'> & { base?: string };

/** The methods `methods=` lists, GET when it lists none. */
function methodsListed(call: SyntaxNode): string[] {
  const methods = keywordArguments(call).get('methods');
  return methods && methods.type !== 'none' ? [...methods.text.matchAll(/["']([A-Za-z]+)["']/g)].map((x) => x[1]!.toUpperCase()) : ['GET'];
}

/** A prefix as a mount keeps it: a text, or the texts and names it is made of. */
function prefixAs(e: SyntaxNode): Pick<RouterMountFact, 'prefix' | 'prefixParts'> {
  const parts = partsOf(e);
  if (!parts) return {};
  return parts.every((part) => typeof part === 'string') ? { prefix: parts.join('') } : { prefixParts: parts };
}

/** What a text is made of, in order: what is written, and the names whose texts are kept elsewhere; undefined when anything else is in it. */
function partsOf(e: SyntaxNode): Array<string | { name: string }> | undefined {
  const x = unwrapped(e);
  const text = strValue(x);
  if (text !== undefined) return [text];
  if (x.type === 'identifier' || x.type === 'attribute') {
    const name = chainOf(x);
    return name === undefined || name.startsWith('.') || name.startsWith('this.') ? undefined : [{ name }];
  }
  const inside = x.type === 'string' ? x.namedChildren.filter((c) => c.type === 'string_content' || c.type === 'interpolation')
    : x.type === 'binary_operator' && x.childForFieldName('operator')?.type === '+' ? [x.childForFieldName('left')!, x.childForFieldName('right')!] : undefined;
  if (!inside) return undefined;
  const parts = inside.map((c) => (c.type === 'string_content' ? [c.text] : partsOf(c.type === 'interpolation' ? c.namedChildren[0]! : c)));
  return parts.every((p) => p !== undefined) ? parts.flat() : undefined;
}

/** Whether a statement stands in the body of a class itself, not in a method of it. */
function isInBodyOf(statement: SyntaxNode, cls: SyntaxNode): boolean {
  for (let at = statement.parent; at; at = at.parent) {
    if (at === cls) return true;
    if (at.type === 'function_definition' || at.type === 'class_definition') return false;
  }
  return false;
}

/** The methods of a class, by name. */
function methodsOf(cls: SyntaxNode): Map<string, SyntaxNode> {
  const methods = new Map<string, SyntaxNode>();
  for (const st of cls.childForFieldName('body')?.namedChildren ?? []) {
    const d = st.type === 'decorated_definition' ? st.childForFieldName('definition') : st;
    const name = d?.type === 'function_definition' ? d.childForFieldName('name')?.text : undefined;
    if (d && name !== undefined) methods.set(name, d);
  }
  return methods;
}

/** The texts the body of a class keeps, by name. */
function textsKept(cls: SyntaxNode): Map<string, string> {
  const kept = new Map<string, string>();
  for (const st of cls.childForFieldName('body')?.namedChildren ?? []) {
    const given = st.type === 'expression_statement' && st.namedChildren[0]?.type === 'assignment' ? st.namedChildren[0] : undefined;
    const text = strValue(given?.childForFieldName('right') ?? undefined);
    if (given && text !== undefined) kept.set(given.childForFieldName('left')?.text ?? '', text);
  }
  return kept;
}
