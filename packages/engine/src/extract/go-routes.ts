/**
 * The routes a Go file registers, and where it gives its routers their
 * addresses. The ways a router takes a route are rows of one table: what the
 * package calls its verbs, and which argument answers. A router is followed
 * by what the code says it is (a variable, a field of a type, what a
 * function is handed), and what it is mounted on is recorded for
 * ./mounted-routes.ts, which joins the addresses across files and packages.
 */

import type { AddressTextFact, EndpointFact, FactLocation, HttpFramework, RouterFact, RouterMountFact } from '@recurrsive/core';
import { stableId } from '@recurrsive/core';
import type { GoNames } from './go-names.js';
import { fieldsOf, ROUTER_TYPE, specsOf, structOf, type Given, type GoScopes } from './go-scopes.js';
import { ANSWERER, toRequests } from './go-answers.js';
import { argumentsOf, calleeOf, functionAround, isFunction, lastName, listedIn, literalElement, operandOf, parametersOf, pointedAt, resultsOf, stringValue, typeName, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** How a package's routers take their routes. */
interface Routing {
  framework: HttpFramework;
  /** Its types that routes are registered on. */
  types: RegExp;
  /** Which of the functions after the path answers: the first, with middleware after it, or the last, with middleware before it. */
  answers: 'first' | 'last';
}

const ROUTING: ReadonlyMap<string, Routing> = new Map<string, Routing>([
  ['net/http', { framework: 'net-http', types: /^ServeMux$/, answers: 'first' }],
  ['github.com/gin-gonic/gin', { framework: 'gin', types: /^(Engine|RouterGroup|IRouter|IRoutes)$/, answers: 'last' }],
  ['github.com/labstack/echo', { framework: 'echo', types: /^(Echo|Group|Router)$/, answers: 'first' }],
  ['github.com/go-chi/chi', { framework: 'chi', types: /^(Mux|Router)$/, answers: 'first' }],
  ['github.com/gofiber/fiber', { framework: 'fiber', types: /^(App|Router|Group)$/, answers: 'last' }],
  ['github.com/gorilla/mux', { framework: 'gorilla-mux', types: /^(Router|Route)$/, answers: 'first' }],
  ['github.com/julienschmidt/httprouter', { framework: 'httprouter', types: /^Router$/, answers: 'first' }],
]);

const VERBS = 'GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE';
/** A method that registers a route for the verb it is called by: as every router spells them, or in capitals alone (`router.GET`), which nothing else is. */
const VERB = new RegExp(`^(${VERBS}|Get|Head|Post|Put|Patch|Delete|Options|Connect|Trace)$`);
/** A pattern of the standard library that names its method: `POST /items/{id}`; and how one begins. */
const PATTERN = new RegExp(`^(${VERBS})[ \\t]+([^ \\t]*)$`);
const VERB_BEFORE = new RegExp(`^(${VERBS})[ \\t]+`);
/** On its own router the method may be any word (`PROPFIND /files/`). */
const ANY_PATTERN = /^([A-Z]+)[ \t]+([^ \t]*)$/;
const IS_VERB = new RegExp(`^(${VERBS})$`);
/** What Gorilla's router asks of a request besides its path and its method: two routes that ask for different things are two. */
const ASKS_MORE = /^(Host|Headers|HeadersRegexp|Queries|Schemes|MatcherFunc)$/;
/** Methods that register a route for any verb. */
const ANY_VERB = /^(Any|All|HandleFunc|Handle)$/;
/** Methods handed the verb, or a list of them, before the path. */
const VERB_FIRST = /^(Method|MethodFunc|Add|Match|Handle|Handler|HandlerFunc)$/;
/** What a package that routes requests says in its name, where its types are not known. */
const SERVES_WEB = /rout|mux|http|web|serve/i;
/** What serves files as they are: no route of the project's. */
const SERVES_FILES = /^net\/http\.(FileServer|FileServerFS)$/;
/** What is around a handler without being one: the wrapper's argument answers. */
const ONLY_WRAPS = /^net\/http\.(HandlerFunc|StripPrefix|TimeoutHandler|MaxBytesHandler|AllowQuerySemicolons)$/;
/** A handler is looked for this deep in what wraps it, and among this many expressions: more is a file made to have them. */
const MOST_WRAPPED = 5;
const MOST_LOOKED_AT = 200;
/** A router kept under another name is followed through this many. */
const MOST_NAMES = 20;
/** A name that may hold more texts than this is no address anybody could read. */
const MOST_TEXTS = 3;
/** A text kept for addresses is no longer than this. */
const LONGEST_ADDRESS = 100;

/** What the reader of a file gives its routes' reader, and what is recorded. */
interface RoutesOf {
  path: string;
  names: GoNames;
  loc: (node: SyntaxNode) => FactLocation;
  out: { endpoints: EndpointFact[]; routers: RouterFact[]; mounts: RouterMountFact[]; addressTexts: AddressTextFact[]; frameworks: Set<string> };
}

/** A router, where the code names one: what the joining knows it by, and what was added to its address on the way. */
interface Router { id: string; prefix: string }

/** The interface whatever answers has: which of the types that do is not in the code. */
const ANY_HANDLER = /^net\/http\.Handler(Func)?$/;

/** What a route is registered by: its path as far as the code writes it, the verb and the host in front of it, and whether it is all there. */
interface Pattern { path: string; verb?: string; host?: string; whole: boolean }

/** What may answer a route: the names of functions, the likeliest first, and a router, where it is one or a function may give one. */
interface Answers { names: string[]; router?: { router: Router; stripped?: string }; makers: Array<{ router: string; prefix: string }> }

export class GoRoutes {
  private readonly scopes: GoScopes;
  private readonly kept = new Map<string, RouterFact>();

  constructor(private readonly file: RoutesOf) {
    this.scopes = file.names.scopes;
  }

  /** The texts the file keeps for addresses, and the routers its types keep: what another file of the package may name. */
  declared(root: SyntaxNode): void {
    for (const st of root.namedChildren) {
      for (const spec of specsOf(st)) {
        const values = listedIn(spec.childForFieldName('value'));
        spec.childrenForFieldName('name').filter((n) => n.type !== ',').forEach((name, i) => {
          const text = this.text(values[i]);
          if (text !== undefined && text.startsWith('/') && text.length <= LONGEST_ADDRESS) this.file.out.addressTexts.push({ name: name.text, text, loc: this.file.loc(spec) });
        });
      }
    }
  }

  // ── Calls ────────────────────────────────────────────────────────────────

  /** A call: a route it registers, or a router it gives an address or hands to a function. */
  call(call: SyntaxNode): void {
    const callee = calleeOf(call);
    const args = argumentsOf(call);
    const method = lastName(callee) ?? '';
    const operand = operandOf(callee);
    if (operand && args.length > 0 && (this.registers(call, operand, method, args) || this.mounts(call, operand, method, args) || this.chained(call, operand, method, args))) return;
    // `users.Register(v1.Group("/users"))`: what the function is handed is mounted where it is
    const to = args.length > 0 && !this.scopes.packageFunction(callee)?.startsWith('net/http.') ? this.file.names.named(callee) : undefined;
    if (to === undefined || to.startsWith('.')) return;
    args.forEach((arg, at) => {
      const on = this.isRouter(arg) ? this.routerOf(arg) : undefined;
      if (on) this.mount(handedTo(to, at), on, '', call);
    });
  }

  /** A route: `r.GET("/x", …)`, `mux.HandleFunc("POST /x", …)`, `r.Method("GET", "/x", …)`. */
  private registers(call: SyntaxNode, operand: SyntaxNode, method: string, args: readonly SyntaxNode[]): boolean {
    const routing = this.routingOf(operand);
    // In a package nobody can say, a verb in capitals with a path and an answer is a route; `Get` is what a cache has too
    const verb = VERB.test(method) && (routing !== undefined || method === method.toUpperCase()) ? method.toUpperCase() : undefined;
    if ((verb !== undefined || ANY_VERB.test(method)) && args.length > 1 && (routing || this.mayRegister(operand, method, args.slice(1)))) {
      const pattern = this.patternOf(args[0], routing?.framework === 'net-http');
      // gin's own `Handle("GET", "/x", …)` names the verb first
      if (pattern && !IS_VERB.test(pattern.path) && (verb !== undefined || pattern.verb !== undefined || routing || pattern.path.startsWith('/'))) {
        const after = this.linksAfter(call);
        const verbs = verb !== undefined ? [verb] : pattern.verb !== undefined ? [pattern.verb] : after.verbs ?? this.verbsOf(operand) ?? ['ALL'];
        return this.route(call, operand, { routing, verbs, pattern, asksMore: [...(pattern.host !== undefined ? [pattern.host] : []), ...after.asksMore] }, args.slice(1));
      }
    }
    if (!routing || !VERB_FIRST.test(method) || args.length < 3) return false;
    const verbs = this.verbs(args[0]!);
    const pattern = this.patternOf(args[1]);
    return verbs.length > 0 && pattern !== undefined && this.route(call, operand, { routing, verbs, pattern, asksMore: [] }, args.slice(2));
  }

  /**
   * Whether a call on a value of a package this reader does not know may
   * register a route: the project's own client has a `POST` too, and a bot's
   * commands are handled (`bot.Handle("/start", …)`).
   */
  private mayRegister(operand: SyntaxNode, method: string, answers: readonly SyntaxNode[]): boolean {
    const type = this.scopes.typeOf(operand);
    if (type !== undefined && !ROUTER_TYPE.test(type)) {
      const isOwn = !type.includes('/');
      const spec = isOwn ? this.scopes.top.get(type) : undefined;
      if ((spec && spec.childForFieldName('type')?.type !== 'interface_type') || (!isOwn && !VERB.test(method) && !SERVES_WEB.test(type))) return false;
    }
    return answers.some((a) => this.mayAnswer(a));
  }

  /** Whether a value can be what answers a route, as far as the file says: a function, what a call gives, or a value that serves. */
  private mayAnswer(e: SyntaxNode, deep = MOST_WRAPPED): boolean {
    const x = pointedAt(e);
    if (x.type === 'func_literal') return true;
    if (deep === 0 || !/^(identifier|selector_expression|call_expression|composite_literal)$/.test(x.type)) return false;
    const type = this.scopes.typeOf(x);
    const serves = type !== undefined && (ANSWERER.test(type) || this.scopes.methods.has(`${type}.ServeHTTP`));
    if (x.type === 'composite_literal') return serves;
    const given = x.type === 'identifier' ? this.scopes.givenTo(x) : undefined;
    if (given) return serves || (given.value !== undefined && !given.of && (given.at !== 0 || this.mayAnswer(given.value, deep - 1)));
    // A type the file declares, or one of the language, is said not to serve; what another file declares is not
    const spec = type === undefined ? undefined : this.scopes.top.get(type);
    return serves || spec === undefined || spec.type === 'function_declaration';
  }

  /** Gorilla's route built link by link: `r.Methods("GET").Path("/x").HandlerFunc(h)`. */
  private chained(call: SyntaxNode, operand: SyntaxNode, method: string, args: readonly SyntaxNode[]): boolean {
    if (!/^(Handler|HandlerFunc)$/.test(method) || this.routingOf(operand)?.framework !== 'gorilla-mux') return false;
    let path = '';
    let verbs: string[] = [];
    const asksMore: string[] = [];
    let at = operand;
    for (let step = 0; at.type === 'call_expression' && step < MOST_NAMES; step++) {
      const link = lastName(calleeOf(at)) ?? '';
      const given = argumentsOf(at);
      if (link === 'Path' || link === 'PathPrefix') path = `${this.text(given[0]) ?? ''}${path}`;
      if (link === 'Methods') verbs = given.flatMap((g) => this.verbs(g));
      if (ASKS_MORE.test(link)) asksMore.push(asked(link, given));
      at = operandOf(calleeOf(at)) ?? at;
    }
    if (path === '') return false;
    const after = this.linksAfter(call);
    return this.route(call, at, { routing: this.routingOf(at), verbs: verbs.length > 0 ? verbs : after.verbs ?? this.verbsOf(at) ?? ['ALL'], pattern: { path, whole: true }, asksMore: [...asksMore, ...after.asksMore] }, args);
  }

  /** What Gorilla's `HandleFunc("/x", h).Methods("GET", "POST").Queries("q", "{q}")` asks after the route. */
  private linksAfter(call: SyntaxNode): { verbs?: string[]; asksMore: string[] } {
    let verbs: string[] = [];
    const asksMore: string[] = [];
    for (let at = call; ;) {
      const selector = at.parent?.type === 'selector_expression' ? at.parent : undefined;
      const next = selector?.parent?.type === 'call_expression' ? selector.parent : undefined;
      if (!next || !selector) return { ...(verbs.length > 0 ? { verbs } : {}), asksMore };
      const link = lastName(selector) ?? '';
      if (link === 'Methods') verbs = argumentsOf(next).flatMap((a) => this.verbs(a));
      else if (ASKS_MORE.test(link)) asksMore.push(asked(link, argumentsOf(next)));
      at = next;
    }
  }

  /** The verbs a router was made for: `gets := r.Methods("GET").Subrouter()`. */
  private verbsOf(router: SyntaxNode, deep = MOST_WRAPPED): string[] | undefined {
    const [made, another] = this.scopes.origins(router);
    if (made?.type !== 'call_expression' || another || deep === 0) return undefined;
    let at: SyntaxNode | undefined = made;
    for (let step = 0; at?.type === 'call_expression' && step < MOST_NAMES; step++) {
      const callee = calleeOf(at);
      if (lastName(callee) === 'Methods') return argumentsOf(at).flatMap((a) => this.verbs(a));
      at = operandOf(callee);
    }
    return at?.type === 'identifier' && this.scopes.packageOf(at) === undefined ? this.verbsOf(at, deep - 1) : undefined;
  }

  // ── Patterns ─────────────────────────────────────────────────────────────

  /** What a route is registered by. Where the code makes the beginning of the path (`options.BaseURL + "/orders"`), what is written after it is what is known. */
  private patternOf(e: SyntaxNode | undefined, isStandard = false): Pattern | undefined {
    const written = this.text(e);
    if (written !== undefined) {
      const named = (isStandard ? ANY_PATTERN : PATTERN).exec(written);
      const at = named ? named[2]! : written;
      // `api.example.com/orders`: the standard library reads a host before the first slash
      const slash = (named || isStandard) && !at.startsWith('/') ? at.indexOf('/') : 0;
      return { path: slash > 0 ? at.slice(slash) : at, ...(slash > 0 ? { host: at.slice(0, slash) } : {}), ...(named ? { verb: named[1]! } : {}), whole: true };
    }
    const path = this.endOf(e);
    const verb = path === undefined ? undefined : VERB_BEFORE.exec(this.startOf(e!))?.[1];
    return path === undefined ? undefined : { path, ...(verb !== undefined ? { verb } : {}), whole: false };
  }

  /** How a path the code begins itself ends, as it is written: `/orders` of `options.BaseURL + "/orders"`. */
  private endOf(path: SyntaxNode | undefined): string | undefined {
    const x = path && unwrapped(path);
    const right = x?.type === 'binary_expression' && x.childForFieldName('operator')?.type === '+' ? this.text(x.childForFieldName('right')!) : undefined;
    return right?.startsWith('/') ? right : undefined;
  }

  /** How what the code joins begins, as far as it is written: `GET ` of `"GET " + base + "/orders"`. */
  private startOf(e: SyntaxNode): string {
    let x = unwrapped(e);
    for (let step = 0; step < MOST_NAMES; step++) {
      const text = this.text(x);
      if (text !== undefined || x.type !== 'binary_expression') return text ?? '';
      x = unwrapped(x.childForFieldName('left')!);
    }
    return '';
  }

  private route(call: SyntaxNode, on: SyntaxNode, said: { routing: Routing | undefined; verbs: readonly string[]; pattern: Pattern; asksMore: readonly string[] }, answers: readonly SyntaxNode[]): boolean {
    const { routing, verbs, pattern, asksMore } = said;
    const found = this.answersIn(answers, routing?.answers ?? 'first');
    if (!found) return true;
    // A router that answers under a path is mounted there; the path stays before its own unless something strips it
    if (found.router) {
      this.mounted(found, this.routerOf(on) ?? { id: DEFAULT_ROUTER, prefix: '' }, found.router.stripped ?? '', call);
      return true;
    }
    const own = this.routerOf(on);
    // What the code begins the path with is not known: the route is on a router of its own, somewhere under this one
    const router = own && !pattern.whole ? this.underUnknown(own, call) : own;
    // A router puts the first slash before a path written without it
    const plain = plainPath(pattern.path);
    const path = plain === '' || plain.startsWith('/') || !routing || routing.framework === 'net-http' ? plain : `/${plain}`;
    const framework = routing?.framework ?? (pattern.verb !== undefined ? 'net-http' : 'unknown');
    const at = `${router?.prefix ?? ''}${path}`;
    const place = this.placeOf(call, on, router);
    const { out } = this.file;
    if (router) this.keep(router.id, call);
    for (const method of verbs) {
      out.endpoints.push({
        id: stableId('endpoint', this.file.path, method, at, call.startIndex), method, path: at, framework, loc: this.file.loc(call),
        ...(found.names[0] !== undefined ? { handler: found.names[0] } : {}), ...(found.names.length > 1 || found.names[0]?.endsWith('()') ? { mayAnswer: found.names } : {}),
        ...(found.makers.length > 0 ? { mayMount: found.makers } : {}),
        ...(router ? { router: router.id } : {}), ...(place !== undefined ? { arm: place } : {}), ...(plain !== pattern.path ? { pattern: pattern.path } : {}),
        ...(asksMore.length > 0 ? { asksMore: asksMore.join(' ') } : {}),
        readsBody: 'unknown', hasValidation: false,
      });
    }
    if (framework !== 'unknown') out.frameworks.add(framework);
    return true;
  }

  /**
   * Where a route is registered, told from the places that need not run with
   * it: an arm of a condition, and, on a router many places share (the
   * standard library's own, one an object keeps), the function and the value
   * it is written on: a program that serves two APIs registers `/healthz` in
   * a function for each.
   */
  private placeOf(call: SyntaxNode, on: SyntaxNode, router: Router | undefined): string | undefined {
    const arm = armOf(call);
    if (router && /@\d/.test(router.id)) return arm;
    const fn = functionAround(call);
    return `${fn ? this.file.names.ofFunction(fn) : ''}|${on.text.length <= LONGEST_ADDRESS ? on.text : ''}${arm !== undefined ? `|${arm}` : ''}`;
  }

  // ── What answers ─────────────────────────────────────────────────────────

  /**
   * What may answer a route: a handler is often in the hands of others that
   * wrap it (`auth(limit(s.create))`), or is made by a function that is given
   * what it needs (`handleUsers(store)`), and which of the names is a
   * handler's is known once every file is read ({@link SymbolFact.answers}).
   * What a call gives is named with `()`. Nothing for files served as they are.
   */
  private answersIn(answers: readonly SyntaxNode[], which: Routing['answers']): Answers | undefined {
    const answer = which === 'last' ? answers[answers.length - 1] : answers[0];
    const found: Answers = { names: [], makers: [] };
    if (!answer) return found;
    const names = new Set<string>();
    const seen = new Set<SyntaxNode>();
    let files = false;
    const servedBy = (type: string | undefined): void => {
      if (type !== undefined && !ANY_HANDLER.test(type)) names.add(`${this.scopes.written(type)}.ServeHTTP`);
    };
    const look = (e: SyntaxNode, deep: number, stripped?: string): void => {
      const x = pointedAt(e);
      if (deep > MOST_WRAPPED || seen.has(x) || seen.size > MOST_LOOKED_AT) return;
      seen.add(x);
      if (x.type === 'call_expression') {
        const callee = calleeOf(x);
        const by = this.scopes.packageFunction(callee);
        if (by !== undefined && SERVES_FILES.test(by)) files = true;
        const args = argumentsOf(x);
        const prefix = by === 'net/http.StripPrefix' ? this.text(args[0]) : stripped;
        for (const arg of which === 'last' ? [...args].reverse() : args) look(arg, deep + 1, prefix);
        const name = this.file.names.named(callee);
        if (name === undefined || name.startsWith('.') || (by !== undefined && ONLY_WRAPS.test(by))) return;
        servedBy(this.scopes.typeOf(x));
        names.add(`${name}()`);
        found.makers.push({ router: name, prefix: prefix ?? '' });
        return;
      }
      // One among others that takes no request is what they need, not what answers
      if (x.type === 'func_literal' && (deep === 0 || toRequests(x, this.scopes))) names.add(this.file.names.named(x)!);
      if (x.type === 'composite_literal') names.add(`${typeName(x.childForFieldName('type')) ?? ''}.ServeHTTP`);
      if (x.type !== 'identifier' && x.type !== 'selector_expression') return;
      if (!found.router && this.isRouter(x)) {
        const router = this.wholeOf(x);
        if (router) found.router = { router, ...(stripped !== undefined ? { stripped } : {}) };
      }
      const name = this.file.names.named(x);
      if (name !== undefined && !name.startsWith('.')) names.add(name);
      servedBy(this.scopes.typeOf(x));
      // What a variable was given: `handler := auth(orders.NewHandler(db))`; and what `handler.ServeHTTP` is of
      const given = x.type === 'identifier' ? this.scopes.heldBy(x).filter((g) => g.value && !g.of && g.value !== x) : [];
      for (const { value } of given) look(value!, deep, stripped);
      if (given.length === 0 && lastName(x) === 'ServeHTTP') look(operandOf(x)!, deep + 1, stripped);
    };
    look(answer, 0);
    if (files) return undefined;
    // Another verb's path is no router's; and of what the names say together, each once
    return { ...found, names: [...names] };
  }

  /** What a router that answers for others serves: Gorilla's, made for a part of another (`mux.NewRouter().PathPrefix("/api").Subrouter()`), all of that one, whose addresses its routes are written with. */
  private wholeOf(x: SyntaxNode): Router | undefined {
    const router = this.routerOf(x);
    if (!router || this.routingOf(x)?.framework !== 'gorilla-mux') return router;
    let { id } = router;
    for (let step = 0; step < MOST_NAMES; step++) {
      const above = this.file.out.mounts.find((m) => m.router === id);
      if (!above) break;
      id = above.onto;
    }
    return { id, prefix: '' };
  }

  // ── Routers ──────────────────────────────────────────────────────────────

  /** How the routers of a value's package take routes, when it is one of them. */
  private routingOf(e: SyntaxNode): Routing | undefined {
    // The standard library's own router: `http.HandleFunc`
    if (this.scopes.packageOf(e) === 'net/http') return ROUTING.get('net/http');
    const type = this.scopes.typeOf(e);
    return routingOfType(type) ?? this.embeddedIn(type)?.routing;
  }

  /** The router a type of the file has among its fields as its own (`type API struct { chi.Router }`): its routes are registered on that. */
  private embeddedIn(type: string | undefined): { routing: Routing; field: string } | undefined {
    const struct = type === undefined ? undefined : structOf(this.scopes.top.get(type));
    for (const field of struct ? fieldsOf(struct) : []) {
      const routing = field.embedded ? routingOfType(this.scopes.fullType(typeName(field.type))) : undefined;
      if (routing) return { routing, field: field.name };
    }
    return undefined;
  }

  /** Whether a value is a router: of a package's kind, of a type that says so by its name, or made by grouping routes. */
  private isRouter(e: SyntaxNode): boolean {
    const x = pointedAt(e);
    if (this.scopes.packageOf(x) !== undefined) return false;
    if (this.routingOf(x) || this.scopes.packageFunction(x) === DEFAULT_MUX) return true;
    const type = this.scopes.typeOf(x);
    if (type !== undefined && ROUTER_TYPE.test(type)) return true;
    const value = x.type === 'identifier' ? this.scopes.givenTo(x)?.value : x;
    return value !== undefined && value !== e && this.groupIn(unwrapped(value)) !== undefined;
  }

  /**
   * The grouping a chain of calls starts with: `rg.Group("/orders")` of
   * `rg.Group("/orders").Use(auth)`, with no prefix where the code makes it.
   */
  private groupIn(e: SyntaxNode): { on: SyntaxNode; prefix: string | undefined } | undefined {
    let at: SyntaxNode | undefined = e;
    for (let step = 0; at?.type === 'call_expression' && step < MOST_NAMES; step++) {
      const callee = calleeOf(at);
      const on = operandOf(callee);
      const [first] = argumentsOf(at);
      if (on && /^(Group|PathPrefix|Route|Mount)$/.test(lastName(callee) ?? '')) {
        const prefix = first ? this.text(first) : '';
        if (prefix !== undefined ? prefix === '' || prefix.startsWith('/') : !isAnswer(first!) && this.isRouter(on)) return { on, prefix };
      }
      at = on;
    }
    return undefined;
  }

  /** The router a value is, with what is added to its address there; undefined when the code does not say. */
  private routerOf(e: SyntaxNode, deep = MOST_NAMES): Router | undefined {
    const x = pointedAt(e);
    if (deep === 0) return undefined;
    if (x.type === 'call_expression') {
      const group = this.groupIn(x);
      if (group) {
        const on = this.routerOf(group.on, deep - 1);
        if (!on || group.prefix !== undefined) return on && { id: on.id, prefix: `${on.prefix}${group.prefix!}` };
        return this.underUnknown(on, x);
      }
      const callee = calleeOf(x);
      // `mux.NewRouter().PathPrefix("/api")`: made there, and kept under no name
      if (this.scopes.packageFunction(callee) !== undefined) {
        if (!this.routingOf(x)) return undefined;
        const id = `@${x.startPosition.row + 1}:${x.startPosition.column + 1}`;
        this.keep(id, x);
        return { id, prefix: '' };
      }
      // `r.With(auth)`: the same router
      const on = operandOf(callee);
      return on && this.routingOf(on) ? this.routerOf(on, deep - 1) : undefined;
    }
    if (this.scopes.packageFunction(x) === DEFAULT_MUX) return { id: DEFAULT_ROUTER, prefix: '' };
    if (x.type === 'selector_expression') {
      const of = this.scopes.packageOf(operandOf(x)) === undefined ? this.scopes.typeOf(operandOf(x)!) : undefined;
      return of === undefined ? undefined : { id: `${this.scopes.written(of)}.${lastName(x) ?? ''}`, prefix: '' };
    }
    if (x.type !== 'identifier' || this.scopes.packageOf(x) !== undefined) return undefined;
    return this.routerNamed(x, deep);
  }

  /** The router a variable holds. One given another value in an arm of a condition may be either, and answers where each does. */
  private routerNamed(x: SyntaxNode, deep: number): Router | undefined {
    if (!this.scopes.givenTo(x)) return { id: x.text, prefix: '' };
    const held = this.scopes.heldBy(x);
    const made = held.filter((g) => g.value !== undefined || g.parameter !== undefined);
    const [given, ...others] = made.length > 0 ? made : held;
    if (!given) return undefined;
    if (others.length === 0) return this.routerGiven(x.text, given, deep);
    const id = `${x.text}@${made.map((g) => g.name.startPosition.row + 1).join(',')}`;
    if (!this.kept.has(id)) {
      this.keep(id, given.name);
      for (const each of made) {
        const on = this.routerGiven(x.text, each, deep - 1);
        if (on) this.mount(id, on, '', each.name);
      }
    }
    return { id, prefix: '' };
  }

  /** The router a name is given in one place. */
  private routerGiven(name: string, given: Given, deep: number): Router | undefined {
    const value = given.value && unwrapped(given.value);
    // Another name for one: `r := s.router`
    if (value && (value.type === 'selector_expression' || value.type === 'identifier') && !given.of) return this.routerOf(value, deep - 1);
    // What a method is called on has its router as a field
    const own = given.parameter && given.parameter.at === undefined ? typeName(given.type) : undefined;
    const embedded = this.embeddedIn(own);
    if (embedded) return { id: `${own!}.${embedded.field}`, prefix: '' };
    const id = `${name}@${given.name.startPosition.row + 1}`;
    this.made(id, given, value, deep);
    return { id, prefix: '' };
  }

  /** A router of its own, known by its line, under an address the code makes. */
  private underUnknown(on: Router, at: SyntaxNode): Router {
    const id = `@${at.startPosition.row + 1}`;
    if (!this.kept.has(id)) {
      this.keep(id, at);
      this.mount(id, on, undefined, at);
    }
    return { id, prefix: '' };
  }

  /** A router a function makes, groups or is handed, met for the first time: what it is known by, and where it answers. */
  private made(id: string, given: Given, value: SyntaxNode | undefined, deep: number): void {
    if (this.kept.has(id)) return;
    const router = this.keep(id, given.name);
    if (given.parameter) return this.handed(router, given.name, given.parameter, deep);
    if (value?.type !== 'call_expression') return;
    const on = operandOf(calleeOf(value));
    const from = this.groupIn(value) || (on && this.scopes.packageOf(on) === undefined && this.routingOf(on)) ? this.routerOf(value, deep - 1) : undefined;
    if (from) this.mount(id, from, '', value);
  }

  /** A router a function is handed: mounted where the function is called, or where it is written for one that groups routes (`r.Route("/x", func(r chi.Router) { … })`). */
  private handed(router: RouterFact, name: SyntaxNode, { fn, at }: { fn: SyntaxNode; at: number | undefined }, deep: number): void {
    const call = fn.parent?.type === 'argument_list' ? fn.parent.parent : undefined;
    if (fn.type !== 'func_literal' || call?.type !== 'call_expression') {
      const q = handedTo(this.file.names.ofFunction(fn), at);
      router.known.push(q, `${this.file.path}#${q}`);
      return;
    }
    const operand = operandOf(calleeOf(call));
    if (!operand || parametersOf(fn)[0]?.name !== name) return;
    const on = this.groupIn(operand) || this.isRouter(operand) ? this.routerOf(operand, deep - 1) : undefined;
    const before = argumentsOf(call).find((a) => a !== fn);
    if (on) this.mount(router.router, on, before ? this.text(before) : '', call);
  }

  /** `r.Mount("/admin", admin.Routes())`, `r.Route("/users", s.userRoutes)`, `app.Use("/api", api)`: what is mounted where. */
  private mounts(call: SyntaxNode, operand: SyntaxNode, method: string, args: readonly SyntaxNode[]): boolean {
    if (!/^(Mount|Route|Group|Use)$/.test(method) || !this.isRouter(operand)) return false;
    const prefix = args.length > 1 ? this.text(args[0]) : '';
    if (method === 'Use' && (args.length < 2 || prefix === undefined)) return false;
    const mounted = args[args.length > 1 ? 1 : 0]!;
    const on = this.routerOf(operand);
    if (!on || mounted.type === 'func_literal') return true;
    const found = this.answersIn([mounted], 'first');
    if (found && (found.router || found.makers.length > 0)) this.mounted(found, on, prefix, call);
    // A function that is handed the router: `s.userRoutes`
    else if (found?.names[0] !== undefined) this.mount(handedTo(found.names[0], 0), on, prefix, call);
    return true;
  }

  /** Mounts what answers under an address: the router that a function makes there, or the one in the hands of what wraps it, whichever it proves to be. */
  private mounted({ router, makers }: Answers, on: Router, prefix: string | undefined, call: SyntaxNode): void {
    if (router) this.mount(router.router.id, on, prefix, call, makers.map((m) => m.router));
    for (const maker of makers) this.mount(maker.router, on, prefix, call);
  }

  /** What a function gives back: a router it made is known by the function's name (`func Routes() http.Handler { …; return logged(r) }`). */
  returned(st: SyntaxNode): void {
    const fn = functionAround(st);
    if (!fn || fn.type === 'func_literal') return;
    const type = this.scopes.fullType(typeName(resultsOf(fn)[0]));
    if (type === undefined || !(ANSWERER.test(type) || ROUTER_TYPE.test(type) || routingOfType(type))) return;
    const value = listedIn(st.namedChildren[0])[0];
    const router = value ? this.routerIn(value) : this.routerInResult(fn, st);
    const kept = router && this.kept.get(router.id);
    const name = this.file.names.ofFunction(fn);
    // One it was handed is its caller's
    if (kept && !kept.known.includes(name) && !kept.known.some((k) => k.endsWith(')'))) kept.known.push(name);
  }

  /** The router a function gives back under the name its result has: `func routes() (r chi.Router) { …; return }`. */
  private routerInResult(fn: SyntaxNode, st: SyntaxNode): Router | undefined {
    const name = listedIn(fn.childForFieldName('result'))[0]?.childrenForFieldName('name')[0];
    const [given] = name ? this.scopes.heldBy(st, name.text) : [];
    return name && given ? this.routerGiven(name.text, given, MOST_NAMES) : undefined;
  }

  /** A router, in the hands of what wraps it: `cors.Handler(options)(r)`, `http.TimeoutHandler(r, …)`. */
  private routerIn(e: SyntaxNode, deep = MOST_WRAPPED): Router | undefined {
    const x = pointedAt(e);
    if (deep === 0) return undefined;
    if (this.isRouter(x)) {
      const router = this.routerOf(x);
      if (!router || router.prefix === '') return router;
      // Grouped where it is given back: a router of its own there
      const id = `@${x.startPosition.row + 1}:${x.startPosition.column + 1}`;
      if (!this.kept.has(id)) {
        this.keep(id, x);
        this.mount(id, router, '', x);
      }
      return { id, prefix: '' };
    }
    for (const arg of x.type === 'call_expression' ? argumentsOf(x) : []) {
      const router = this.routerIn(arg, deep - 1);
      if (router) return router;
    }
    return undefined;
  }

  /** A router an object keeps: `s.router = chi.NewRouter()`, `s.api = r.Group("/api")`, `&Server{router: r}`. */
  assigned(target: SyntaxNode, value: SyntaxNode): void {
    const x = pointedAt(target);
    if (x.type !== 'selector_expression' || !this.isRouter(value)) return;
    const router = this.routerOf(x);
    if (router) this.keeps(router.id, value, target);
  }

  /** The same, in a literal of the type: `&Server{router: r}`. */
  written(literal: SyntaxNode): void {
    const type = typeName(literal.childForFieldName('type'));
    if (type === undefined) return;
    for (const element of listedIn(literal.childForFieldName('body'))) {
      const value = element.type === 'keyed_element' ? literalElement(element.childForFieldName('value')!) : undefined;
      if (value && this.isRouter(value)) this.keeps(`${type}.${element.childForFieldName('key')!.text}`, value, element);
    }
  }

  private keeps(id: string, value: SyntaxNode, at: SyntaxNode): void {
    this.keep(id, at);
    const on = this.routerOf(value);
    if (on && on.id !== id) this.mount(id, on, '', at);
  }

  private keep(id: string, at: SyntaxNode): RouterFact {
    let router = this.kept.get(id);
    if (!router) {
      router = { router: id, known: [], loc: this.file.loc(at) };
      this.kept.set(id, router);
      this.file.out.routers.push(router);
    }
    return router;
  }

  /** `prefix` is undefined where the code makes it: what goes before the routes there is not known. */
  private mount(router: string, onto: Router, prefix: string | undefined, at: SyntaxNode, unless: string[] = []): void {
    if (router !== onto.id) this.file.out.mounts.push({ router, onto: onto.id, ...(prefix !== undefined ? { prefix: `${onto.prefix}${prefix}` } : {}), ...(unless.length > 0 ? { unless } : {}), loc: this.file.loc(at) });
  }

  // ── Texts ────────────────────────────────────────────────────────────────

  /** A text as the file writes it: a literal, a constant of the file, or several joined. */
  text(e: SyntaxNode | undefined, deep = MOST_WRAPPED): string | undefined {
    const x = e && unwrapped(e);
    if (!x || deep === 0) return undefined;
    if (x.type === 'binary_expression') {
      if (x.childForFieldName('operator')?.type !== '+') return undefined;
      const left = this.text(x.childForFieldName('left')!, deep - 1);
      const right = left === undefined ? undefined : this.text(x.childForFieldName('right')!, deep - 1);
      return right === undefined ? undefined : `${left}${right}`;
    }
    // `http.MethodPost + " /items"`
    if (x.type === 'selector_expression') return /^net\/http\.Method([A-Z][a-z]+)$/.exec(this.scopes.packageFunction(x) ?? '')?.[1]?.toUpperCase();
    if (x.type !== 'identifier') return stringValue(x);
    if (this.scopes.givenTo(x)) {
      const held = this.scopes.heldBy(x);
      if (held.length > MOST_TEXTS) return undefined;
      const texts = new Set(held.map((g) => (g.of || g.parameter || !g.value || g.at !== 0 ? undefined : this.text(g.value, deep - 1))));
      return texts.size === 1 ? [...texts][0] : undefined;
    }
    // A variable of the file's top level may be given another value anywhere
    return this.scopes.top.get(x.text)?.type === 'const_spec' ? this.text(this.scopes.valueAtTop(x.text), deep - 1) : undefined;
  }

  /** The verbs a value names: `"GET"`, `http.MethodPost`, a list of either. */
  private verbs(e: SyntaxNode): string[] {
    const x = unwrapped(e);
    if (x.type === 'composite_literal') return listedIn(x.childForFieldName('body')).flatMap((item) => this.verbs(literalElement(item)));
    const verb = (this.text(x) ?? '').toUpperCase();
    return IS_VERB.test(verb) ? [verb] : [];
  }
}

/** The router `http.HandleFunc` registers on: one for the whole program. */
const DEFAULT_ROUTER = 'http.DefaultServeMux';
const DEFAULT_MUX = 'net/http.DefaultServeMux';

/** How a router a function is handed is known: by the function, and which of its arguments it is (`Register(0)`); a function may be handed several. */
const handedTo = (name: string, at: number | undefined): string => `${name}(${at ?? ''})`;

/** What a link asks of a request, as the code writes it. */
const asked = (link: string, args: readonly SyntaxNode[]): string => `${link}(${args.map((a) => a.text).join(', ')})`.slice(0, 2 * LONGEST_ADDRESS);

/** How the routers of a type's package take routes. */
function routingOfType(type: string | undefined): Routing | undefined {
  const dot = type?.indexOf('.', type.lastIndexOf('/')) ?? -1;
  const routing = type === undefined || dot < 0 ? undefined : ROUTING.get(type.slice(0, dot));
  return routing?.types.test(type!.slice(dot + 1).split('.', 1)[0]!) ? routing : undefined;
}

/** Whether an argument is what answers, not an address. */
const isAnswer = (e: SyntaxNode): boolean => pointedAt(e).type === 'func_literal';

/**
 * A path as it is read: a parameter without the pattern it must fit
 * (`{id:[0-9]+}` is `{id}`), and the standard library's own marks gone
 * (`{$}` for the path and nothing under it, `{rest...}` for all that follows).
 */
function plainPath(written: string): string {
  let path = '';
  let depth = 0;
  let inPattern = false;
  for (const char of written.replace(PATTERN, '$2').replace(/\{\$\}$/, '').replace(/\.\.\.\}/g, '}')) {
    if (char === '{' && depth++ > 0) continue;
    if (char === '}') {
      if (--depth > 0) continue;
      inPattern = false;
    } else if (depth === 1 && char === ':') inPattern = true;
    if (!inPattern && depth < 2) path += char;
  }
  return path;
}

/** The arm of the nearest `if`, `switch` or `select` a call is written in, within its function: of two arms one runs. */
function armOf(n: SyntaxNode): string | undefined {
  for (let at = n; at.parent && !isFunction(at); at = at.parent) {
    const above = at.parent;
    if (/^(expression_case|default_case|type_case|communication_case)$/.test(above.type)) return `${above.startIndex}`;
    if (above.type === 'if_statement' && at.type === 'block') return `${above.startIndex}:${above.childForFieldName('consequence') === at ? 0 : 1}`;
  }
  return undefined;
}
