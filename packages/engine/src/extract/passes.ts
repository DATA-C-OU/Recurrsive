/**
 * What a request passes through before a route's handler, on each way it
 * can reach the route: what the route is registered with, what runs first
 * on its router, and on every router or application that one is mounted on,
 * in this file or another. Each reader says what a file puts first and
 * where (`RunsFirstFact`), and what a route is registered with
 * (`EndpointFact.passes`); this joins them, one way for every framework, as
 * ./mounted-routes.ts joins addresses. What order things run in and how far
 * they reach is the framework's, and is in what the readers say.
 *
 * It says what is passed, and not what that does: whoever asks (does
 * anything check the body? does anything ask who is calling?) reads the
 * function each step runs, or knows its package. A step nobody could follow
 * stays, with neither, so that what is not known is not taken for absent.
 */

import type {
  AddressTextFact, EndpointFact, ExportFact, FactLocation, ImportFact, KeptStepsFact, PassedFact, RouterFact, RouterMountFact, RunsFirstFact, SymbolFact,
} from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';
import { Declared, GivenNames } from './given-names.js';
import { AddressTexts, Routers, mountsByRouter, type Placed, type RouterId } from './mounted-routes.js';

/** What is joined. */
export interface Passing {
  endpoints: EndpointFact[];
  symbols: readonly SymbolFact[];
  imports: readonly ImportFact[];
  exports: readonly ExportFact[];
  routers: readonly RouterFact[];
  mounts: readonly RouterMountFact[];
  addressTexts: readonly AddressTextFact[];
  runsFirst: readonly RunsFirstFact[];
  keptSteps: readonly KeptStepsFact[];
}

/** Mounts followed outward from one route, and ways to it that are told apart: past them, what more it may pass is not known. */
const MOST_STEPS = 200;
const MOST_WAYS = 8;
/** What is kept under a name may be made of what is kept under another, through this many. */
const MOST_KEPT = 4;
/** What is kept of one way to a route, and read of one list of steps: more than anybody registers. The last then says that there is more. */
export const MOST_PASSED = 300;
/** Times it is asked, over all routes, whether something runs for one: a project past it was made to cost them, and what its other routes pass is not known. */
const MOST_ASKED = 20_000_000;

/** What asks a router of Koa's for the middleware that answers its routes: it runs what the router puts first for those alone, so no other route passes through it. */
const KOA_ROUTES = /\.(routes|allowedMethods)$/;
const KOA: ReadonlySet<string> = new Set(['koa', '@koa/router', 'koa-router']);

/** A step nobody read: what a request passes through where the code does not say. */
const notRead = (loc: FactLocation): PassedFact => ({ name: '', loc });

/** One way to a route, as much of it as is kept. */
const kept = (way: PassedFact[], loc: FactLocation): PassedFact[] => (way.length <= MOST_PASSED ? way : [...way.slice(0, MOST_PASSED - 1), notRead(loc)]);
/** The ways to a route that are told apart. */
const apart = (ways: PassedFact[][], loc: FactLocation): PassedFact[][] => (ways.length <= MOST_WAYS ? ways : [...ways.slice(0, MOST_WAYS - 1), [notRead(loc)]]);

// ── What each step is ────────────────────────────────────────────────────

/** Follows what files call their steps to what each is: a function of the project, or a package's. */
class Steps {
  private readonly functions = new Declared<SymbolFact>();
  private readonly byQualifiedName = new Map<string, SymbolFact>();
  /** What is left to be read of what one step is made of: lists are kept in lists, each as wide as the last. */
  private left = MOST_PASSED;
  private readonly kept = new Declared<PassedFact>();
  private readonly onServer = new Map<string, PassedFact[]>();
  /** What each file's names are imported from. */
  private readonly imported = new Map<string, Map<string, { imp: ImportFact; exported: string }>>();

  constructor(facts: Passing, private readonly names: GivenNames, private readonly routers: Routers) {
    for (const s of facts.symbols) {
      if (s.kind !== 'function' && s.kind !== 'method') continue;
      this.functions.add(s.loc.file, s.qualifiedName.slice(s.loc.file.length + 1), s);
      this.byQualifiedName.set(s.qualifiedName, s);
    }
    for (const k of facts.keptSteps) {for (const step of k.steps) {
      if (k.onServer) addUnder(this.onServer, k.name, step);
      else this.kept.add(k.loc.file, k.name, step);
    }}
    for (const imp of facts.imports) {
      if (!imp.bindings || imp.typeOnly) continue;
      const own = this.imported.get(imp.file) ?? new Map<string, { imp: ImportFact; exported: string }>();
      this.imported.set(imp.file, own);
      for (const [local, exported] of Object.entries(imp.bindings)) own.set(local, { imp, exported });
    }
  }

  private isKoa(file: string): boolean {
    return [...this.imported.get(file)?.values() ?? []].some(({ imp }) => KOA.has(imp.packageName ?? ''));
  }

  /** What something puts first, wherever that is: a function of the project that is handed the router says so itself. */
  put(fact: RunsFirstFact): PassedFact[] {
    const steps = this.follow(fact.step);
    return fact.setsUp ? steps.filter((step) => step.runs === undefined) : steps;
  }

  /** What a step is: itself with what it runs or is from, or the several it is made of; none for what turns out to run nothing first (a router, mounted there). */
  follow(step: PassedFact): PassedFact[] {
    this.left = MOST_PASSED;
    return this.madeOf(step, 0);
  }

  /**
   * What answers a route, with what the route is registered with, as steps
   * of the routes after it: none when it hands no request on. What it is
   * made with is what does, or does not (`wrap(checkCat)`), and what is not
   * known to may.
   */
  handedOn(e: EndpointFact, own: readonly PassedFact[]): PassedFact[] {
    const answers = e.mayHandOn!;
    const last = answers[answers.length - 1]!;
    // Of several that may each answer, one that hands on is enough
    const asked = last.maybe ? answers.filter((step) => step.maybe) : [last];
    const sure = asked.map((step) => this.isHandedOnBy(step));
    if (!sure.some((said) => said !== false)) return [];
    const steps = [...own, ...answers.flatMap((step) => this.follow(step))];
    return sure.includes(true) ? steps : steps.map((step) => ({ ...step, maybe: true as const }));
  }

  /**
   * Whether a step hands on the request it is given; undefined when that is
   * not known. A package's is taken to: did it answer instead, no request
   * would reach what comes after it.
   */
  private isHandedOnBy(step: PassedFact): boolean | undefined {
    const { given, ...itself } = step;
    const inside = this.inside(step, given);
    const said = (inside.length > 0 ? inside : this.follow(itself)).map(({ name, runs, package: from }) => {
      if (runs === undefined) return from !== undefined ? true : undefined;
      const fn = this.byQualifiedName.get(runs);
      // One that is called makes what answers, and may give what is not written there
      return fn?.handsOn ?? (name.endsWith('()') ? undefined : false);
    });
    return said.includes(true) ? true : said.includes(undefined) ? undefined : false;
  }

  /** What a step is made with that is a function of the project: it runs too (`wrap(checkCat)`). */
  private inside(step: PassedFact, given: readonly string[] | undefined): PassedFact[] {
    return (given ?? []).flatMap((name) => {
      const [fn, another] = this.names.findMember(step.loc.file, name, this.functions);
      return fn && !another ? [{ name, runs: fn.qualifiedName, loc: step.loc }] : [];
    });
  }

  private madeOf(step: PassedFact, deep: number): PassedFact[] {
    const { given, ...one } = step;
    return [...this.itself(one, deep), ...this.inside(step, given)];
  }

  private itself(step: PassedFact, deep: number): PassedFact[] {
    const file = step.loc.file;
    if (step.loads !== undefined) return this.loaded(step, step.loads, deep);
    if (step.runs !== undefined || step.name === '') return [step];
    const isDecorator = step.name.startsWith('@');
    const name = step.name.replace(/^@|\(\)$/g, '');
    const given = deep < MOST_KEPT && name.includes('.') ? this.onServer.get(name.slice(name.lastIndexOf('.') + 1)) : undefined;
    // What the project puts on its server under a name is the project's, though a package made the server
    if (step.package !== undefined) return given && step.package === 'fastify' ? this.asWritten(step, given, deep) : [step];
    if (!isDecorator) {
      if (this.routers.meant(file, { router: name }).length > 0 || (KOA_ROUTES.test(name) && this.isKoa(file))) return [];
      if (step.name.endsWith('()') && this.routers.meant(file, { router: name, returned: true }).length > 0) return [];
      const [fn, another] = this.names.findMember(file, name, this.functions);
      if (fn && !another) {
        // A method a class writes in place of the one it has from another may call that one too
        const inherited = name.includes('.') && deep < MOST_KEPT ? this.names.findMember(file, name, this.kept) : [];
        return [{ ...step, runs: fn.qualifiedName }, ...this.asWritten({ ...step, maybe: true }, inherited, deep)];
      }
    }
    const kept = this.names.findMember(file, name, this.kept);
    if (kept.length > 0 && deep < MOST_KEPT) return this.asWritten(step, kept, deep);
    // A decorator that is made of nothing that runs is no step
    if (isDecorator) return [];
    const [root = '', ...rest] = name.split('.');
    const from = this.imported.get(file)?.get(root);
    if (from) {
      const { imp, exported } = from;
      if (imp.resolved || imp.kind === 'workspace' || imp.kind === 'relative') return [step];
      // A package's is known by the name the package gives it
      const known = ['*', 'default'].includes(exported) ? [root, ...rest] : [exported, ...rest];
      return [{ ...step, name: `${known.join('.')}${step.name.endsWith('()') ? '()' : ''}`, package: imp.packageName ?? imp.specifier }];
    }
    return given ? this.asWritten(step, given, deep) : [step];
  }

  /** What a module loaded in place gives, or a member of it: a router mounted there, a function, or steps it keeps. */
  private loaded(step: PassedFact, spec: string, deep: number): PassedFact[] {
    const { loads: _from, ...here } = step;
    const file = step.loc.file;
    const member = step.name.replace(/\(\)$/, '') || '*';
    if ([{}, { returned: true as const }].some((how) => this.routers.meant(file, { router: spec, loads: true, member, ...how }).length > 0)) return [];
    const [fn, another] = this.names.inModule(file, spec, this.functions, member);
    if (fn && !another) return [{ ...here, runs: fn.qualifiedName }];
    const kept = this.names.inModule(file, spec, this.kept, member);
    return kept.length > 0 && deep < MOST_KEPT ? this.asWritten(here, kept, deep) : [here];
  }

  /** The steps kept under a name, for the route and the parameter the name is given for. */
  private asWritten(step: PassedFact, kept: readonly PassedFact[], deep: number): PassedFact[] {
    const steps: PassedFact[] = [];
    for (const k of kept) {
      if (this.left < 0) break;
      appendAll(steps, this.left-- === 0 ? [notRead(k.loc)] : this.madeOf(k, deep + 1));
    }
    return steps.map((k) => ({ ...k, ...(step.maybe ? { maybe: true as const } : {}), ...(step.parameter !== undefined ? { parameter: step.parameter } : {}) }));
  }
}

// ── Which routes each runs for ───────────────────────────────────────────

/** The pieces of a path between its slashes. */
const segments = (path: string): string[] => path.split('/').filter((part) => part !== '');
/** A piece that stands for any other: a parameter, or a pattern. */
const stands = (part: string): boolean => /^[:{*(<]/.test(part);
/** The end of a path that is for whatever follows, with what it starts with, if anything: `*`, `*rest`, `{*rest}`, `(.*)`, `:rest(.*)`, `:rest{.+}`, `:rest*`, `api*`. */
const OPEN_END = /^(.*?)(?:\{?\*\w*\}?|(?::\w+)?[({]\.[*+][)}])$/;

/** The path something runs for, read once: asked of every route of its router. */
class Pattern {
  private readonly pieces: string[];
  /** It runs for whatever follows, when that starts so. */
  private readonly rest: string | undefined;
  /** Its last piece may be missing (`/cats/:id?`). */
  private readonly mayEnd: boolean;

  constructor(path: string) {
    this.pieces = segments(path.toLowerCase());
    const last = this.pieces[this.pieces.length - 1] ?? '';
    const open = OPEN_END.exec(last)?.[1];
    if (open !== undefined) this.pieces.pop();
    this.rest = open !== undefined && stands(open) ? '' : open;
    this.mayEnd = last.endsWith('?') && open === undefined;
  }

  /** Whether it runs for every path there is. */
  get isEvery(): boolean {
    return this.rest === '' && this.pieces.length === 0;
  }

  /** Whether it runs for a route's: piece by piece, and past its end when it is open. */
  runsFor(path: readonly string[]): boolean {
    const { pieces, rest } = this;
    const reaches = rest !== undefined ? path.length >= pieces.length && (path[pieces.length] ?? '').startsWith(rest) : path.length === pieces.length || (this.mayEnd && path.length === pieces.length - 1);
    return reaches && pieces.every((part, i) => i >= path.length || part === path[i] || stands(part));
  }
}

/** Where a route, or a router that leads to it, is registered; the route's path from there on, in pieces (undefined when the code makes part of it), and its method. */
interface Registered { loc: FactLocation; path: readonly string[] | undefined; method: string }

/** Something that runs first on a router: for which requests, where it is put there, and through which router handed to a function, if through one. */
interface Put extends Pick<RunsFirstFact, 'inOrder' | 'loc'> {
  /** The router, as the file names it. */
  onto: string;
  steps: readonly PassedFact[];
  /** The file that puts it first, wherever that leads to this router from. */
  file: string;
  /** Absent when it runs for every path. */
  paths?: readonly Pattern[];
  /** The one method it runs for the requests of. Absent when it runs for every one. */
  method?: string;
  through?: RouterId;
}

/** How much later one call of a file ends than another. The calls of one chain all start where the chain does, and end in turn. */
const endsAfter = (one: FactLocation, other: FactLocation): number => (one.endLine ?? one.line) - (other.endLine ?? other.line) || (one.endColumn ?? 0) - (other.endColumn ?? 0);

/** The functions of each file by their lines: whether two calls are written in the same one, and so run in the order they are written. */
class Bodies {
  private readonly of = new Map<string, FactLocation[]>();
  /** The function around each line asked for, looked for once. */
  private readonly known = new Map<string, FactLocation | undefined>();

  constructor(symbols: readonly SymbolFact[]) {
    for (const s of symbols) if (s.kind === 'function' || s.kind === 'method') addUnder(this.of, s.loc.file, s.loc);
  }

  private around(file: string, line: number): FactLocation | undefined {
    const asked = `${line} ${file}`;
    if (this.known.has(asked)) return this.known.get(asked);
    let inner: FactLocation | undefined;
    for (const loc of this.of.get(file) ?? []) if (loc.line <= line && line <= (loc.endLine ?? loc.line) && loc.line !== loc.endLine && (!inner || loc.line >= inner.line)) inner = loc;
    this.known.set(asked, inner);
    return inner;
  }

  /** How much later one call runs than another, by where they end; undefined when they are not written in the same function. */
  order(one: FactLocation, other: FactLocation): number | undefined {
    return one.file === other.file && this.around(one.file, one.line) === this.around(other.file, other.line) ? endsAfter(one, other) : undefined;
  }
}

/** The method of a route that answers every one. */
const EVERY_METHOD = 'ALL';

/** What a route is registered with, followed to what each is. */
type OwnSteps = (e: EndpointFact) => readonly PassedFact[];

/** What runs first on each router, and the ways to a route through the routers its own is mounted on. */
class Ways {
  private readonly on = new Map<RouterId, Put[]>();
  private readonly needsMount = new Set<RouterId>();
  private readonly isParents = new Set<RouterId>();
  private readonly madeAt = new Map<RouterId, FactLocation>();
  private readonly bodies: Bodies;
  private followed = 0;
  private asked = 0;

  constructor(facts: Passing, steps: Steps, ownOf: OwnSteps, private readonly routers: Routers, private readonly mountsOf: ReadonlyMap<RouterId, readonly Placed[]>, private readonly isProduct: (file: string) => boolean) {
    this.bodies = new Bodies(facts.symbols);
    for (const r of facts.routers) {
      const id = `${r.loc.file}#${r.router}`;
      this.madeAt.set(id, r.loc);
      if (r.needsMount) this.needsMount.add(id);
      if (r.isParents) this.isParents.add(id);
    }
    const first = facts.runsFirst.flatMap((fact): Put[] => {
      const { onto, paths, inOrder, loc } = fact;
      return onto === undefined ? [] : [{ onto, steps: steps.put(fact), file: loc.file, loc, ...(inOrder ? { inOrder } : {}), ...(paths ? { paths: paths.map((path) => new Pattern(path)) } : {}) }];
    });
    // A route whose handler hands the request on runs first for those after it, as what `use` is given does
    const handedOn = facts.endpoints.flatMap((e): Put[] => (!e.mayHandOn || e.router === undefined ? []
      : [{ onto: e.router, steps: steps.handedOn(e, ownOf(e)), file: e.loc.file, loc: e.loc, inOrder: true, paths: [new Pattern(e.path)], ...(e.method !== EVERY_METHOD ? { method: e.method } : {}) }]));
    for (const put of [...first, ...handedOn].sort((a, b) => (a.file === b.file ? endsAfter(a.loc, b.loc) : a.file < b.file ? -1 : 1))) if (put.steps.length > 0) this.put(put);
  }

  /** Puts something first on the routers a file means by a name; and, for one that is really the router it is mounted on, on that one, where it is handed over. */
  private put(what: Put): void {
    const on = (id: RouterId, put: Put, seen: ReadonlySet<RouterId>): void => {
      addUnder(this.on, id, put);
      if (seen.has(id)) return;
      for (const { mount, onto: parents } of this.mountsOf.get(id) ?? []) {
        if (mount.whole || this.isParents.has(id)) for (const next of parents) on(next, { ...put, loc: mount.loc, through: id }, new Set([...seen, id]));
      }
    };
    for (const id of this.routers.meant(what.file, { router: what.onto })) on(id, what, new Set());
  }

  /** What of a router's steps a request for a route passes, coming from another router when it is reached through one: as much as is kept of a way. */
  private passedOn(id: RouterId, at: Registered, from: RouterId | undefined): PassedFact[] {
    const passed: PassedFact[] = [];
    for (const put of this.on.get(id) ?? []) {
      if (passed.length > MOST_PASSED) break;
      if (++this.asked > MOST_ASKED) return [notRead(put.loc)];
      // What the router it came through put there is counted there
      if (put.through !== undefined && put.through === from) continue;
      // What a test puts before the routes it asks says nothing of the product's
      if (this.isProduct(at.loc.file) && !this.isProduct(put.file)) continue;
      const runs = this.runsFor(put, at);
      if (runs === 'no') continue;
      const order = put.inOrder ? this.bodies.order(put.loc, at.loc) : undefined;
      // What one call is given runs before the router it mounts (`app.use('/cats', check, cats)`), and a route is no step of its own
      if (order === undefined || order < 0 || (order === 0 && from !== undefined)) appendAll(passed, runs === 'yes' ? put.steps : put.steps.map((step) => ({ ...step, maybe: true as const })));
    }
    return passed;
  }

  /** Whether something runs for the requests of a route, by their method and path: maybe, where it does for some of them. */
  private runsFor({ method, paths }: Put, at: Registered): 'yes' | 'no' | 'maybe' {
    // What is asked for with HEAD is what GET answers
    const some = method !== undefined && at.method === EVERY_METHOD;
    if (method !== undefined && !some && method !== at.method && !(method === 'GET' && at.method === 'HEAD')) return 'no';
    if (paths && at.path === undefined) return paths.some((path) => path.isEvery) && !some ? 'yes' : 'maybe';
    return paths && !paths.some((path) => path.runsFor(at.path!)) ? 'no' : some ? 'maybe' : 'yes';
  }

  private to(id: RouterId, at: Registered, from: RouterId | undefined, through: ReadonlySet<RouterId>): PassedFact[][] {
    const madeAt = this.madeAt.get(id) ?? at.loc;
    if (++this.followed > MOST_STEPS) return [[notRead(madeAt)]];
    // A circle of mounts leads to no application
    if (through.has(id)) return [];
    const here = this.passedOn(id, at, from);
    const inner = new Set([...through, id]);
    const mounts = this.mountsOf.get(id) ?? [];
    let before = mounts.flatMap(({ mount, prefix, onto }): PassedFact[][] => {
      const path = at.path === undefined || prefix === undefined ? undefined : [...segments(prefix.toLowerCase()), ...at.path];
      return onto.length === 0 ? [[notRead(mount.loc)]] : onto.flatMap((next) => this.to(next, { ...at, loc: mount.loc, path }, id, inner));
    });
    if (before.length === 0) before = [this.needsMount.has(id) || mounts.length > 0 ? [notRead(madeAt)] : []];
    return apart(before, madeAt).map((way) => kept([...way, ...here], madeAt));
  }

  /** The ways to a route that is registered on a router; one no reader could name is reached through what nobody read. */
  of(e: EndpointFact): PassedFact[][] {
    this.followed = 0;
    const own = e.router === undefined ? [] : this.routers.meant(e.loc.file, { router: e.router });
    const ways = own.flatMap((id) => this.to(id, { loc: e.loc, path: segments(e.path.toLowerCase()), method: e.method }, undefined, new Set()));
    return ways.length > 0 ? ways : [[notRead(e.loc)]];
  }
}

/** The order NestJS runs what is around a handler in, by the method of each: guards, then interceptors, then pipes; middleware before them all. */
const NEST_ORDER = ['canActivate', 'intercept', 'transform'];
const nestOrder = (step: PassedFact): number => NEST_ORDER.indexOf(step.name.slice(step.name.lastIndexOf('.') + 1));

/** The applications that answer with what their files lead to, and what every request to each passes through. */
class Applications {
  private readonly made: Array<{ loc: FactLocation; files: ReadonlySet<string>; first: PassedFact[] }>;

  constructor(facts: Passing, steps: Steps, isProduct: (file: string) => boolean) {
    const loads = new Map<string, string[]>();
    for (const imp of facts.imports) if (imp.resolved && !imp.typeOnly) addUnder(loads, imp.file, imp.resolved);
    const everywhere = facts.runsFirst.filter((f) => f.onto === undefined && isProduct(f.step.loc.file)).map((f) => ({ file: f.step.loc.file, steps: steps.put(f) }));
    this.made = facts.routers.filter((r) => r.loadsRoutes && isProduct(r.loc.file)).map((r) => {
      const files = new Set([r.loc.file]);
      for (const file of files) for (const next of loads.get(file) ?? []) files.add(next);
      return { loc: r.loc, files, first: everywhere.filter((f) => files.has(f.file)).flatMap((f) => f.steps) };
    });
    // What no application here is seen to load (another package of the workspace sets the application up) may be any one's
    const anyones = everywhere.filter((f) => !this.made.some(({ files }) => files.has(f.file))).flatMap((f) => f.steps.map((step) => ({ ...step, maybe: true as const })));
    for (const app of this.made) app.first = kept([...app.first, ...anyones], app.loc);
  }

  /** The ways to a route of a file: through each application that answers with it, or through one nobody read. */
  waysTo(e: EndpointFact): PassedFact[][] {
    const loading = this.made.filter(({ files }) => files.has(e.loc.file)).map(({ first }) => first);
    return loading.length > 0 ? loading : [[notRead(e.loc)]];
  }
}

/** Says of each parameter a framework fills with the body whether its type is a class: what is imported only as a type is still declared somewhere. */
function declareBodies(facts: Passing): void {
  const asked = facts.endpoints.flatMap((e) => (e.bodyParameters ?? []).filter((p) => p.declares === undefined).map((p) => ({ p, file: e.loc.file })));
  if (asked.length === 0) return;
  const names = new GivenNames(facts.imports.map((imp) => (imp.typeOnly ? { ...imp, typeOnly: false } : imp)), facts.exports, []);
  const types = new Declared<SymbolFact>();
  for (const s of facts.symbols) if (s.kind !== 'function' && s.kind !== 'method') types.add(s.loc.file, s.qualifiedName.slice(s.loc.file.length + 1), s);
  for (const { p, file } of asked) {
    const [declared] = names.find(file, p.type.replace(/<[\s\S]*$/, ''), types);
    if (declared) p.declares = declared.kind === 'class' ? 'class' : 'shape';
  }
}

/**
 * Says of each route what a request passes through before its handler, in
 * place, from what the route's reader said it is registered with. Asked
 * before routes are given their addresses: what runs first on a router is
 * told by the path under it, as the route's is.
 */
export function joinPasses(facts: Passing, names: GivenNames, isProduct: (file: string) => boolean): void {
  declareBodies(facts);
  const read = facts.endpoints.filter((e) => e.passes !== undefined);
  if (read.length === 0) return;
  const routers = new Routers(facts.routers, names);
  const steps = new Steps(facts, names, routers);
  const owns = new Map(read.map((e) => [e, e.passes!.flat().flatMap((step) => steps.follow(step))]));
  const ways = new Ways(facts, steps, (e) => owns.get(e) ?? [], routers, mountsByRouter(facts.mounts, routers, new AddressTexts(facts.addressTexts, names), isProduct), isProduct);
  const applications = new Applications(facts, steps, isProduct);
  for (const e of read) {
    const own = owns.get(e)!;
    const isNest = e.framework === 'nestjs';
    e.passes = apart(isNest ? applications.waysTo(e) : ways.of(e), e.loc)
      .map((way) => kept(isNest ? [...way, ...own].sort((a, b) => nestOrder(a) - nestOrder(b)) : [...way, ...own], e.loc));
    delete e.mayHandOn;
  }
}
