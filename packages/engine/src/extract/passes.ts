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

/** What asks a router of Koa's for the middleware that answers its routes: it runs what the router puts first for those alone, so no other route passes through it. */
const KOA_ROUTES = /\.(routes|allowedMethods)$/;
const KOA: ReadonlySet<string> = new Set(['koa', '@koa/router', 'koa-router']);

/** A step nobody read: what a request passes through where the code does not say. */
const notRead = (loc: FactLocation): PassedFact => ({ name: '', loc });

// ── What each step is ────────────────────────────────────────────────────

/** Follows what files call their steps to what each is: a function of the project, or a package's. */
class Steps {
  private readonly functions = new Declared<SymbolFact>();
  private readonly kept = new Declared<PassedFact>();
  private readonly onServer = new Map<string, PassedFact[]>();
  /** What each file's names are imported from. */
  private readonly imported = new Map<string, Map<string, { imp: ImportFact; exported: string }>>();

  constructor(facts: Passing, private readonly names: GivenNames, private readonly routers: Routers) {
    for (const s of facts.symbols) if (s.kind === 'function' || s.kind === 'method') this.functions.add(s.loc.file, s.qualifiedName.slice(s.loc.file.length + 1), s);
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
  follow(step: PassedFact, deep = 0): PassedFact[] {
    const { given, ...one } = step;
    const file = step.loc.file;
    // What it is made with that is a function of the project runs too (`wrap(checkCat)`)
    const inside = (given ?? []).flatMap((name) => {
      const [fn, another] = this.names.findMember(file, name, this.functions);
      return fn && !another ? [{ name, runs: fn.qualifiedName, loc: step.loc }] : [];
    });
    return [...this.itself(one, deep), ...inside];
  }

  private itself(step: PassedFact, deep: number): PassedFact[] {
    const file = step.loc.file;
    if (step.loads !== undefined) return this.loaded(step, step.loads, deep);
    if (step.runs !== undefined || step.package !== undefined || step.name === '') return [step];
    const isDecorator = step.name.startsWith('@');
    const name = step.name.replace(/^@|\(\)$/g, '');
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
    const given = rest.length > 0 ? this.onServer.get(rest[rest.length - 1]!) : undefined;
    return given && deep < MOST_KEPT ? this.asWritten(step, given, deep) : [step];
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
    return kept.flatMap((k) => this.follow(k, deep + 1)).map((k) => ({ ...k, ...(step.maybe ? { maybe: true as const } : {}), ...(step.parameter !== undefined ? { parameter: step.parameter } : {}) }));
  }
}

// ── Which routes each runs for ───────────────────────────────────────────

/** The pieces of a path between its slashes. */
const segments = (path: string): string[] => path.split('/').filter((part) => part !== '');
/** A piece that stands for any other: a parameter, or a pattern. */
const stands = (part: string): boolean => /^[:{*(<]/.test(part);

/** Whether something that runs for a path runs for a route's: piece by piece, and past its end when it ends in `*`. */
function runsFor(pattern: string, path: string): boolean {
  const asked = segments(pattern);
  const open = asked[asked.length - 1]?.startsWith('*') === true;
  if (open) asked.pop();
  const given = segments(path);
  return (open ? given.length >= asked.length : given.length === asked.length)
    && asked.every((part, i) => part === given[i] || stands(part) || part.toLowerCase() === given[i]!.toLowerCase());
}

/** Where a route, or a router that leads to it, is registered, and the route's path from there on (undefined when the code makes part of it). */
interface Registered { loc: FactLocation; path: string | undefined }

/** Something that runs first on a router: what, where it is put there, and through which router handed to a function, if through one. */
interface Put { fact: RunsFirstFact; steps: readonly PassedFact[]; file: string; line: number; through?: RouterId }

/** The functions of each file by their lines: whether two places are written in the same one, and so run in the order they are written. */
class Bodies {
  private readonly of = new Map<string, FactLocation[]>();

  constructor(symbols: readonly SymbolFact[]) {
    for (const s of symbols) if (s.kind === 'function' || s.kind === 'method') addUnder(this.of, s.loc.file, s.loc);
  }

  private around(file: string, line: number): FactLocation | undefined {
    let inner: FactLocation | undefined;
    for (const loc of this.of.get(file) ?? []) if (loc.line <= line && line <= (loc.endLine ?? loc.line) && loc.line !== loc.endLine && (!inner || loc.line >= inner.line)) inner = loc;
    return inner;
  }

  /** Whether a line is known to run after a call in the same file: written past its end, in the same function. The calls of one chain all start where the chain does, and end in turn. */
  isAfter(line: number, call: FactLocation): boolean {
    return line > (call.endLine ?? call.line) && this.around(call.file, line) === this.around(call.file, call.line);
  }
}

/** What runs first on each router, and the ways to a route through the routers its own is mounted on. */
class Ways {
  private readonly on = new Map<RouterId, Put[]>();
  private readonly needsMount = new Set<RouterId>();
  private readonly madeAt = new Map<RouterId, FactLocation>();
  private readonly bodies: Bodies;
  private followed = 0;

  constructor(facts: Passing, steps: Steps, private readonly routers: Routers, private readonly mountsOf: ReadonlyMap<RouterId, readonly Placed[]>, private readonly isProduct: (file: string) => boolean) {
    this.bodies = new Bodies(facts.symbols);
    const isParents = new Set<RouterId>();
    for (const r of facts.routers) {
      const id = `${r.loc.file}#${r.router}`;
      this.madeAt.set(id, r.loc);
      if (r.needsMount) this.needsMount.add(id);
      if (r.isParents) isParents.add(id);
    }
    /** Puts what runs first on a router; and, for one that is really the router it is mounted on, on that one, where it is handed over. */
    const put = (id: RouterId, what: Put, seen: ReadonlySet<RouterId>): void => {
      addUnder(this.on, id, what);
      if (seen.has(id)) return;
      for (const { mount, onto } of mountsOf.get(id) ?? []) {
        if (!mount.whole && !isParents.has(id)) continue;
        for (const next of onto) put(next, { ...what, file: mount.loc.file, line: mount.loc.line, through: id }, new Set([...seen, id]));
      }
    };
    for (const fact of facts.runsFirst) {
      if (fact.onto === undefined) continue;
      const followed = steps.put(fact);
      const { file, line } = fact.step.loc;
      if (followed.length > 0) for (const id of routers.meant(file, { router: fact.onto })) put(id, { fact, steps: followed, file, line }, new Set());
    }
  }

  /** What of a router's steps a request for a route passes, coming from another router when it is reached through one. */
  private passedOn(id: RouterId, at: Registered, from: RouterId | undefined): PassedFact[] {
    return (this.on.get(id) ?? []).flatMap(({ fact, steps, file, line, through }) => {
      // What the router it came through put there is counted there
      if (through !== undefined && through === from) return [];
      // What a test puts before the routes it asks says nothing of the product's
      if (this.isProduct(at.loc.file) && !this.isProduct(fact.step.loc.file)) return [];
      if (fact.inOrder && file === at.loc.file && this.bodies.isAfter(line, at.loc)) return [];
      if (!fact.paths) return steps;
      if (at.path === undefined && !fact.paths.some((path) => segments(path)[0]?.startsWith('*'))) return steps.map((step) => ({ ...step, maybe: true as const }));
      return at.path === undefined || fact.paths.some((path) => runsFor(path, at.path!)) ? steps : [];
    });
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
      const path = at.path === undefined || prefix === undefined ? undefined : `${prefix}/${at.path}`;
      return onto.length === 0 ? [[notRead(mount.loc)]] : onto.flatMap((next) => this.to(next, { loc: mount.loc, path }, id, inner));
    });
    if (before.length === 0) before = [this.needsMount.has(id) || mounts.length > 0 ? [notRead(madeAt)] : []];
    if (before.length > MOST_WAYS) before = [...before.slice(0, MOST_WAYS - 1), [notRead(madeAt)]];
    return before.map((way) => [...way, ...here]);
  }

  /** The ways to a route that is registered on a router; one no reader could name is reached through what nobody read. */
  of(e: EndpointFact): PassedFact[][] {
    this.followed = 0;
    const own = e.router === undefined ? [] : this.routers.meant(e.loc.file, { router: e.router });
    const ways = own.flatMap((id) => this.to(id, { loc: e.loc, path: e.path }, undefined, new Set()));
    return ways.length > 0 ? ways : [[notRead(e.loc)]];
  }
}

/** The order NestJS runs what is around a handler in, by the method of each: guards, then interceptors, then pipes; middleware before them all. */
const NEST_ORDER = ['canActivate', 'intercept', 'transform'];
const nestOrder = (step: PassedFact): number => NEST_ORDER.indexOf(step.name.slice(step.name.lastIndexOf('.') + 1));

/** The applications that answer with what their files lead to, and what every request to each passes through. */
class Applications {
  private readonly made: Array<{ files: ReadonlySet<string>; first: PassedFact[] }>;

  constructor(facts: Passing, steps: Steps, isProduct: (file: string) => boolean) {
    const loads = new Map<string, string[]>();
    for (const imp of facts.imports) if (imp.resolved && !imp.typeOnly) addUnder(loads, imp.file, imp.resolved);
    const everywhere = facts.runsFirst.filter((f) => f.onto === undefined && isProduct(f.step.loc.file)).map((f) => ({ file: f.step.loc.file, steps: steps.put(f) }));
    this.made = facts.routers.filter((r) => r.loadsRoutes && isProduct(r.loc.file)).map((r) => {
      const files = new Set([r.loc.file]);
      for (const file of files) for (const next of loads.get(file) ?? []) files.add(next);
      return { files, first: everywhere.filter((f) => files.has(f.file)).flatMap((f) => f.steps) };
    });
    // What no application here is seen to load (another package of the workspace sets the application up) may be any one's
    const anyones = everywhere.filter((f) => !this.made.some(({ files }) => files.has(f.file))).flatMap((f) => f.steps.map((step) => ({ ...step, maybe: true as const })));
    for (const app of this.made) appendAll(app.first, anyones);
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
  const ways = new Ways(facts, steps, routers, mountsByRouter(facts.mounts, routers, new AddressTexts(facts.addressTexts, names), isProduct), isProduct);
  const applications = new Applications(facts, steps, isProduct);
  for (const e of read) {
    const own = e.passes!.flat().flatMap((step) => steps.follow(step));
    const isNest = e.framework === 'nestjs';
    e.passes = (isNest ? applications.waysTo(e) : ways.of(e)).map((way) => (isNest ? [...way, ...own].sort((a, b) => nestOrder(a) - nestOrder(b)) : [...way, ...own]));
  }
}
