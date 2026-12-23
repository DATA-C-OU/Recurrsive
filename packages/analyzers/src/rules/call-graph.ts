/**
 * The call graph of a project's TypeScript, JavaScript and Python: each call a file
 * writes ({@link CallFact}) resolved to the functions it can reach, and what a
 * request handler reaches through them.
 *
 * A call is followed by what the code says, in this order: a function the
 * file declares; one it imports, through every re-export and workspace
 * package; a method of the caller's own class (`this.name`); a member of a
 * module the file imports (`ns.name`, a class's static method); a method of
 * what a file made from an import and kept (`const store = new Store()`,
 * `this.client = new Anthropic()`): the class's own method, and nothing when
 * the import is a package from outside the repository. Anything else
 * called as a member (`state.runPipeline()`) is followed by the method's name
 * alone, as field-based call graphs do (Feldthaus et al., ICSE 2013): to the
 * functions declared under that name in the caller's package and the
 * workspace packages it depends on (code cannot call into a package it does
 * not depend on), when there are at most {@link MAX_NAMESAKES} of them and
 * the name is not one every program calls on its values (`push`, `then`,
 * `send`). A member called on a class (`this.name`, `Class.name` of a class
 * of the repository) that the class does not declare is inherited, so it is
 * followed by its name to methods only, never to a function. What cannot be
 * followed is left out: the graph says what is reached, never that something
 * is not.
 *
 * Python is followed by the same order and its own rules: what a module
 * declares or imports is a name of it, a call of a class runs its
 * `__init__`, and a call by the method's name alone stays among Python's
 * functions, as one of TypeScript stays among TypeScript's.
 */

import { addUnder, COMMON_METHODS, COMMON_METHODS_PYTHON } from '@recurrsive/core';
import type { CallFact, FactLocation, PackageFact, ProjectFacts, SymbolFact } from '@recurrsive/core';
import type { ExportUse } from './export-use.js';

/** What a name is declared as, and where. */
interface Declared { file: string; local: string; kind: string }

/** What a class is when it is a package's from outside the repository. */
const ELSEWHERE = Symbol('elsewhere');
/** An object kept under another name, or given by another function, is followed through this many. */
const MOST_NAMES = 4;
/** More objects than this kept under one name, and it is not known which a call is made on. */
const MOST_OBJECTS = 4;

/** More functions than this under one name, and a call by that name alone is not followed. */
const MAX_NAMESAKES = 3;

/** A function of the graph: its file's path and its qualified name there (`path#Class.method`). */
export type GraphNode = string;

/** A resolved call: the function it reaches, and the call as written. */
export interface GraphEdge {
  to: GraphNode;
  /** What the caller wrote (`state.runPipeline`, `analyzeProject`). */
  text: string;
  /** Called there, or handed over to be called by something else (a thread, a queue, a callback). */
  kind: CallFact['kind'];
  /** Joined by the function's name alone: nothing read says what it is called on. */
  guessed?: true;
  /** Made once, at first use ({@link CallFact.once}). */
  once?: true;
  loc: FactLocation;
}

/** How a function is reached from where a search started: the function before it and the call that leads in. */
export interface Reached {
  start: GraphNode;
  via?: { from: GraphNode; edge: GraphEdge };
}

/** A list, or undefined for an empty one: nothing was found, and it is looked for another way. */
const orNone = <T>(list: T[]): T[] | undefined => (list.length > 0 ? list : undefined);

export class CallGraph {
  private readonly edges = new Map<GraphNode, GraphEdge[]>();
  /** What each file declares, by name. */
  private readonly symbolsOf = new Map<string, Map<string, SymbolFact[]>>();
  private readonly qualified = new Set<string>();
  /** Product functions and methods by name, for calls followed by the name alone. */
  private readonly byName = new Map<string, SymbolFact[]>();
  /** Each file's imported names: its own name → the import and the name the module exports it under. */
  private readonly bindings = new Map<string, Map<string, { imp: ProjectFacts['imports'][number]; exported: string }>>();
  /** Each file's names that hold what an import made (`client`, `this.db`), with the import and the name it was made from. */
  private readonly holders = new Map<string, Map<string, { imp: ProjectFacts['imports'][number]; exported: string }>>();
  /** The classes, by qualified name. */
  private readonly classes = new Map<GraphNode, SymbolFact>();
  /** The methods, by qualified name, that say what class they give an object of. */
  private readonly giving = new Map<GraphNode, SymbolFact>();
  /** Each file's names that hold an object, or give one when called, with its class as the file names it (Python). */
  private readonly objects = new Map<string, Map<string, string[]>>();

  /** Each file's package directory; and, by package directory, the package directories its code can call into. */
  private readonly packageDirOf = new Map<string, string>();
  private readonly callable = new Map<string, Set<string>>();

  /** The files written in Python, and what each takes whole from other modules (`from .orders import *`). */
  private readonly python = new Set<string>();
  private readonly takenWhole = new Map<string, Array<ProjectFacts['imports'][number]>>();

  constructor(facts: ProjectFacts, private readonly exportUse: ExportUse, isProduct: (file: string) => boolean) {
    for (const f of facts.files) {
      this.packageDirOf.set(f.path, f.packageDir ?? '');
      if (f.language === 'python') this.python.add(f.path);
    }
    this.readPackages(facts.packages);
    for (const s of facts.symbols) {
      const file = s.loc.file;
      let names = this.symbolsOf.get(file);
      if (!names) this.symbolsOf.set(file, names = new Map());
      addUnder(names, s.name, s);
      this.qualified.add(s.qualifiedName);
      if (s.kind === 'class') this.classes.set(s.qualifiedName, s);
      else if (s.returns !== undefined) this.giving.set(s.qualifiedName, s);
      if (s.returns !== undefined && s.qualifiedName === `${file}#${s.name}`) this.holdsObject(file, s.name, s.returns);
      if ((s.kind === 'method' || s.kind === 'function') && isProduct(file)) addUnder(this.byName, s.name, s);
    }
    for (const o of facts.objects) this.holdsObject(o.loc.file, o.name, o.of);
    for (const imp of facts.imports) {
      if (this.python.has(imp.file) && imp.names?.includes('*')) addUnder(this.takenWhole, imp.file, imp);
      if (!imp.bindings) continue;
      // What is imported only as a type is never called, but says what a value held under it is
      const own = this.bindings.get(imp.file) ?? new Map();
      if (!imp.typeOnly) for (const [local, exported] of Object.entries(imp.bindings)) own.set(local, { imp, exported });
      this.bindings.set(imp.file, own);
      const held: NonNullable<ReturnType<typeof this.holders.get>> = this.holders.get(imp.file) ?? new Map();
      for (const [local, names] of Object.entries(imp.holders ?? {})) {
        for (const name of names) held.set(name, { imp, exported: imp.bindings[local] ?? '*' });
      }
      if (held.size > 0) this.holders.set(imp.file, held);
    }
    for (const call of facts.calls) this.add(call);
  }

  private holdsObject(file: string, name: string, of: string): void {
    let names = this.objects.get(file);
    if (!names) this.objects.set(file, names = new Map());
    const held = names.get(name) ?? [];
    if (held.length <= MOST_OBJECTS && !held.includes(of)) addUnder(names, name, of);
  }

  private declaredIn(file: string, name: string): readonly SymbolFact[] {
    return this.symbolsOf.get(file)?.get(name) ?? [];
  }

  /** The function a class's object runs under a name: the class's own method, or one of a class it is made from (Python says which). */
  private methodOf(cls: GraphNode, name: string, seen = new Set<GraphNode>()): GraphNode[] {
    if (this.qualified.has(`${cls}.${name}`)) return [`${cls}.${name}`];
    if (seen.has(cls)) return [];
    seen.add(cls);
    const symbol = this.classes.get(cls);
    for (const base of symbol?.extends ?? []) {
      const at = this.classNamed(symbol!.loc.file, base);
      const found = at === undefined ? [] : this.methodOf(at, name, seen);
      if (found.length > 0) return found;
    }
    return [];
  }

  /** What each package can call into: itself and the workspace packages it depends on, directly or through one another. */
  private readPackages(packages: readonly PackageFact[]): void {
    const npm = packages.filter((p) => p.ecosystem === 'npm');
    const dirByName = new Map(npm.filter((p) => p.name).map((p) => [p.name!, p.dir]));
    const direct = new Map(npm.map((p) => [p.dir, Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies })
      .map((name) => dirByName.get(name)).filter((dir): dir is string => dir !== undefined)]));
    for (const p of npm) {
      const reach = new Set([p.dir]);
      const pending = [p.dir];
      for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
        for (const next of direct.get(dir) ?? []) if (!reach.has(next)) { reach.add(next); pending.push(next); }
      }
      this.callable.set(p.dir, reach);
    }
  }

  /** Whether code in `from` can call a function declared in `to`: written in the same language; same package, a workspace package it depends on, or a file no manifest of the repository describes. */
  private canCall(from: string, to: string): boolean {
    if (this.python.has(from) !== this.python.has(to)) return false;
    const reach = this.callable.get(this.packageDirOf.get(from) ?? '');
    return reach === undefined || reach.has(this.packageDirOf.get(to) ?? '') || !this.callable.has(this.packageDirOf.get(to) ?? '');
  }

  private add(call: CallFact): void {
    const from = `${call.loc.file}#${call.from}`;
    const targets = this.resolve(call.loc.file, call.from, call.to, call.kind);
    if (targets.length === 0) return;
    const list = this.edges.get(from) ?? [];
    const how = { ...(this.guesses.has(targets) ? { guessed: true as const } : {}), ...(call.once ? { once: true as const } : {}) };
    for (const to of targets) if (to !== from) list.push({ to, text: call.to, kind: call.kind, ...how, loc: call.loc });
    this.edges.set(from, list);
  }

  private readonly resolved = new Map<string, GraphNode[]>();
  /** The answers that follow a name alone ({@link GraphEdge.guessed}). */
  private readonly guesses = new Set<readonly GraphNode[]>();

  /** The functions a reference written in `file`, inside the function `from`, can reach. Asked of the same names by every rule that follows calls: each is looked up once. */
  resolve(file: string, from: string, to: string, kind: CallFact['kind'] = 'call'): readonly GraphNode[] {
    if (to.includes('#')) return [to];
    // Where it is written matters only for what is the caller's own class's
    const cls = to.startsWith('this.') ? from.split('.', 1)[0]! : '';
    const key = `${file}\0${cls}\0${kind === 'new' ? 'new' : ''}\0${to}`;
    let nodes = this.resolved.get(key);
    if (!nodes) this.resolved.set(key, nodes = this.lookUp(file, cls, to, kind));
    return nodes;
  }

  private lookUp(file: string, cls: string, to: string, kind: CallFact['kind']): GraphNode[] {
    const parts = this.python.has(file) ? this.pastModule(file, to.split('.')) : to.split('.');
    const last = parts[parts.length - 1]!;
    if (parts.length === 1) {
      const own = this.declaredIn(file, to).filter((s) => s.kind === 'function' || s.kind === 'class');
      const found = own.length > 0 ? own.map((s) => ({ file, local: s.qualifiedName.slice(file.length + 1), kind: s.kind })) : this.imported(file, to);
      return found.flatMap((d) => this.entry(d.file, d.local, kind));
    }
    const root = parts[0]!;
    const made = this.madeBy(file, parts);
    if (made) return made;
    if (root === 'this') {
      const own = parts.length === 2 ? this.methodOf(`${file}#${cls}`, parts[1]!) : [];
      if (own.length > 0) return own;
      // `this.name` the class does not declare is inherited; `this.a.name`, a member of what it holds: methods either way
      return this.byItsName(file, last, 'method');
    }
    // A method of a class, by the class: Python's calls say what they are called on when the code does
    const called = this.python.has(file) ? this.classOf(file, parts.slice(0, -1).join('.')) : undefined;
    if (called === ELSEWHERE) return [];
    if (called !== undefined) return orNone(this.methodOf(called, last)) ?? this.byItsName(file, last, 'method');
    const inModule = this.python.has(file) ? this.memberOfModule(file, parts, kind) : [];
    if (inModule.length > 0) return inModule;
    const binding = root !== '' ? this.bindings.get(file)?.get(root) : undefined;
    const targets = binding ? this.exportUse.targetsOf(binding.imp) : [];
    // A member of what a package from outside the repository exports never leads into the repository
    if (binding && targets.length === 0) return [];
    if (binding && parts.length === 2) {
      // `ns.name`: a member of a module imported whole; `Class.name`: a static method of an imported class
      const declared = binding.exported === '*'
        ? targets.flatMap((target) => this.declarationsOf(target, last))
        : targets.flatMap((target) => this.declarationsOf(target, binding.exported)).map((d) => ({ ...d, local: `${d.local}.${last}` }));
      const nodes = declared.flatMap((d) => this.entry(d.file, d.local, kind));
      if (nodes.length > 0) return nodes;
      // A member a class of the repository does not declare is one it inherits: a method, never a function of that name elsewhere
      if (declared.some((d) => d.kind === 'class')) return this.byItsName(file, last, 'method');
    }
    return this.byItsName(file, last);
  }

  /**
   * A call on what the file made from an import and kept: nothing when the
   * import is from outside the repository (an SDK's client, a database's
   * handle), the class's own method when it is a class of the repository.
   * Undefined when the call is not on such a name, or the method cannot be
   * told that way (it is then followed by its name).
   */
  private madeBy(file: string, parts: readonly string[]): GraphNode[] | undefined {
    const held = this.holders.get(file);
    if (!held) return undefined;
    const prefix = held.has(parts.slice(0, 2).join('.')) && parts.length > 2 ? 2 : held.has(parts[0]!) ? 1 : 0;
    if (prefix === 0) return undefined;
    const made = held.get(parts.slice(0, prefix).join('.'))!;
    const targets = this.exportUse.targetsOf(made.imp);
    if (targets.length === 0) return [];
    if (parts.length !== prefix + 1 || made.exported === '*') return undefined;
    const methods = targets.flatMap((t) => this.declarationsOf(t, made.exported))
      .filter((d) => d.kind === 'class').flatMap((d) => this.methodOf(`${d.file}#${d.local}`, parts[prefix]!));
    return orNone(methods);
  }

  /** What `name`, imported into `file`, is declared as. */
  private imported(file: string, name: string): Array<{ file: string; local: string }> {
    const binding = this.bindings.get(file)?.get(name);
    if (!binding || binding.exported === '*') return [];
    return this.exportUse.targetsOf(binding.imp).flatMap((target) => this.declarationsOf(target, binding.exported));
  }

  /** A chain of names with the module it starts with as one name: `app.db.run`, where the file imports `app.db`, is `run` of `app.db`. */
  private pastModule(file: string, parts: readonly string[]): string[] {
    const bound = this.bindings.get(file);
    for (let n = parts.length - 1; bound && n > 1; n--) {
      const module = parts.slice(0, n).join('.');
      if (bound.has(module)) return [module, ...parts.slice(n)];
    }
    return [...parts];
  }

  /** A function of a module that a package the file imports holds: `models.orders.create`, where `models` is a package and `orders` a module of it. */
  private memberOfModule(file: string, parts: readonly string[], kind: CallFact['kind']): GraphNode[] {
    const binding = this.bindings.get(file)?.get(parts[0]!);
    if (binding?.exported !== '*' || parts.length < 3) return [];
    let modules = [...this.exportUse.targetsOf(binding.imp)];
    for (const part of parts.slice(1, -1)) modules = modules.flatMap((m) => this.submodule(m, part));
    return modules.flatMap((m) => this.declarationsOf(m, parts[parts.length - 1]!)).flatMap((d) => this.entry(d.file, d.local, kind));
  }

  /** The module, or the package, a package holds under a name. */
  private submodule(module: string, name: string): string[] {
    if (!module.endsWith('__init__.py')) return [];
    const dir = module.slice(0, -'__init__.py'.length);
    return [`${dir}${name}.py`, `${dir}${name}/__init__.py`].filter((f) => this.python.has(f)).slice(0, 1);
  }

  /** Where what a module gives as `name` is declared: what a TypeScript module exports, what a Python module declares or imports itself. */
  private declarationsOf(file: string, name: string, seen = new Set<string>()): Declared[] {
    if (!this.python.has(file)) return this.exportUse.declarationsOf(file, name);
    const key = `${file}\0${name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const own = this.declaredIn(file, name).filter((s) => s.qualifiedName === `${file}#${name}`);
    if (own.length > 0) return own.map((s) => ({ file, local: name, kind: s.kind }));
    const binding = this.bindings.get(file)?.get(name);
    if (binding) return binding.exported === '*' ? [] : this.exportUse.targetsOf(binding.imp).flatMap((target) => this.declarationsOf(target, binding.exported, seen));
    return (this.takenWhole.get(file) ?? []).flatMap((imp) => this.exportUse.targetsOf(imp).flatMap((target) => this.declarationsOf(target, name, seen)));
  }

  /** The class a name of a file is, by its qualified name: one the file declares, one it imports, or one of a module it imports (`schemas.Order`). */
  classNamed(file: string, name: string): GraphNode | undefined {
    const parts = this.pastModule(file, name.split('.'));
    if (parts.length > 2) return undefined;
    const [root, member] = parts as [string, string | undefined];
    const own = member === undefined ? this.declaredIn(file, root).find((s) => s.kind === 'class') : undefined;
    if (own) return own.qualifiedName;
    const binding = this.bindings.get(file)?.get(root);
    if (!binding || (binding.exported === '*') !== (member !== undefined)) return undefined;
    const one = this.exportUse.targetsOf(binding.imp).flatMap((target) => this.declarationsOf(target, member ?? binding.exported)).find((d) => d.kind === 'class');
    return one && `${one.file}#${one.local}`;
  }

  /**
   * The class of what a chain of names is in a file: the class itself, or
   * that of the object kept under the name where it is declared, given back
   * by the function it names, or held in a field. {@link ELSEWHERE} for an
   * object of a package's from outside the repository.
   */
  private classOf(file: string, name: string, deep = MOST_NAMES): GraphNode | typeof ELSEWHERE | undefined {
    const cls = this.classNamed(file, name);
    if (cls !== undefined || deep === 0) return cls;
    const parts = this.pastModule(file, name.split('.'));
    const root = parts[0]!;
    const binding = this.bindings.get(file)?.get(root);
    if (binding && this.exportUse.targetsOf(binding.imp).length === 0) return ELSEWHERE;
    const last = parts[parts.length - 1]!;
    const kept = parts.length === 1 ? this.objectsNamed(file, root)
      : binding?.exported === '*' && parts.length === 2 ? this.exportUse.targetsOf(binding.imp).flatMap((target) => this.objectsNamed(target, last))
        : this.heldBy(this.classOf(file, parts.slice(0, -1).join('.'), deep - 1), last);
    for (const { in: at, of } of kept) {
      const found = this.classOf(at, of, deep - 1);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /** What a file keeps under a name, as the file that made it names its class. */
  private objectsNamed(file: string, name: string, seen = new Set<string>()): Array<{ in: string; of: string }> {
    if (seen.has(file)) return [];
    seen.add(file);
    const own = this.objects.get(file)?.get(name);
    if (own && own.length > MOST_OBJECTS) return []; // what is so many things says nothing of any call
    if (own) return own.map((of) => ({ in: file, of }));
    const binding = this.bindings.get(file)?.get(name);
    if (binding) return binding.exported === '*' ? [] : this.exportUse.targetsOf(binding.imp).flatMap((target) => this.objectsNamed(target, binding.exported, seen));
    return (this.takenWhole.get(file) ?? []).flatMap((imp) => this.exportUse.targetsOf(imp)).flatMap((target) => this.objectsNamed(target, name, seen));
  }

  /** What the objects of a class give under a name: a method that says what it returns, or a field declared as a class. */
  private heldBy(cls: GraphNode | typeof ELSEWHERE | undefined, name: string): Array<{ in: string; of: string }> {
    if (cls === undefined || cls === ELSEWHERE) return [];
    const methods = this.methodOf(cls, name).flatMap((node) => this.giving.get(node) ?? []);
    if (methods.length > 0) return methods.map((m) => ({ in: m.loc.file, of: m.returns! }));
    const declared = this.classes.get(cls);
    const field = declared?.fields?.find((f) => f.name === name && f.type !== undefined && !f.list);
    return field ? [{ in: declared!.loc.file, of: field.type! }] : [];
  }

  /** The function a call of a declaration enters: the function itself, or a class's constructor for a `new`. */
  private entry(file: string, local: string, kind: CallFact['kind']): GraphNode[] {
    const node = `${file}#${local}`;
    // A class is called like a function in Python
    if (this.qualified.has(`${node}.__init__`)) return [`${node}.__init__`];
    if (kind === 'new') return this.qualified.has(`${node}.constructor`) ? [`${node}.constructor`] : [];
    return this.qualified.has(node) ? [node] : [];
  }

  /**
   * A member called on something whose origin is not known: the product's
   * functions of that name that `file` can call, when few and not a name
   * every program uses; only methods when what it is called on is known to be
   * a class.
   */
  private byItsName(file: string, name: string, only?: 'method'): GraphNode[] {
    if ((this.python.has(file) ? COMMON_METHODS_PYTHON : COMMON_METHODS).has(name)) return [];
    const all = (this.byName.get(name) ?? []).filter((s) => this.canCall(file, s.loc.file));
    const methods = all.filter((s) => s.kind === 'method');
    const chosen = methods.length > 0 || only === 'method' ? methods : all;
    if (chosen.length === 0 || chosen.length > MAX_NAMESAKES) return [];
    const nodes = chosen.map((s) => s.qualifiedName);
    this.guesses.add(nodes);
    return nodes;
  }

  /** The calls out of a function that the graph could follow. */
  callsOf(node: GraphNode): readonly GraphEdge[] {
    return this.edges.get(node) ?? [];
  }

  /**
   * Every function reached from the starting ones, each with how it was
   * first reached (breadth first: the fewest calls from a start).
   *
   * @param follows - Which calls are followed; all of them when it is not given.
   */
  reachFrom(starts: Iterable<GraphNode>, follows: (edge: GraphEdge) => boolean = () => true): Map<GraphNode, Reached> {
    const reached = new Map<GraphNode, Reached>();
    const queue: GraphNode[] = [];
    for (const start of starts) {
      if (reached.has(start)) continue;
      reached.set(start, { start });
      queue.push(start);
    }
    for (let i = 0; i < queue.length; i++) {
      const from = queue[i]!;
      const start = reached.get(from)!.start;
      for (const edge of this.callsOf(from)) {
        if (reached.has(edge.to) || !follows(edge)) continue;
        reached.set(edge.to, { start, via: { from, edge } });
        queue.push(edge.to);
      }
    }
    return reached;
  }

  /** The calls from a start to `node`, in order (empty for a start itself). */
  static pathTo(reached: ReadonlyMap<GraphNode, Reached>, node: GraphNode): GraphEdge[] {
    const path: GraphEdge[] = [];
    for (let at = reached.get(node); at?.via; at = reached.get(at.via.from)) path.unshift(at.via.edge);
    return path;
  }

  /** The function each entry runs (a route's handler, a request hook's), where the graph can tell; the first entry that names a function keeps it. */
  startsOf<E extends { handler?: string; loc: FactLocation }>(entries: readonly E[]): Map<GraphNode, E> {
    const starts = new Map<GraphNode, E>();
    for (const e of entries) {
      if (!e.handler) continue;
      for (const node of this.resolve(e.loc.file, '', e.handler)) if (!starts.has(node)) starts.set(node, e);
    }
    return starts;
  }
}
