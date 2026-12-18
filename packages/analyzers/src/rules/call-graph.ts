/**
 * The call graph of a project's TypeScript and JavaScript: each call a file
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
 */

import { COMMON_METHODS } from '@recurrsive/core';
import type { CallFact, FactLocation, PackageFact, ProjectFacts, SymbolFact } from '@recurrsive/core';
import type { ExportUse } from './export-use.js';

/** More functions than this under one name, and a call by that name alone is not followed. */
const MAX_NAMESAKES = 3;

/** A function of the graph: its file's path and its qualified name there (`path#Class.method`). */
export type GraphNode = string;

/** A resolved call: the function it reaches, and the call as written. */
export interface GraphEdge {
  to: GraphNode;
  /** What the caller wrote (`state.runPipeline`, `analyzeProject`). */
  text: string;
  loc: FactLocation;
}

/** How a function is reached from where a search started: the function before it and the call that leads in. */
export interface Reached {
  start: GraphNode;
  via?: { from: GraphNode; edge: GraphEdge };
}

export class CallGraph {
  private readonly edges = new Map<GraphNode, GraphEdge[]>();
  private readonly symbolsOf = new Map<string, SymbolFact[]>();
  private readonly qualified = new Set<string>();
  /** Product functions and methods by name, for calls followed by the name alone. */
  private readonly byName = new Map<string, SymbolFact[]>();
  /** Each file's imported names: its own name → the import and the name the module exports it under. */
  private readonly bindings = new Map<string, Map<string, { imp: ProjectFacts['imports'][number]; exported: string }>>();
  /** Each file's names that hold what an import made (`client`, `this.db`), with the import and the name it was made from. */
  private readonly holders = new Map<string, Map<string, { imp: ProjectFacts['imports'][number]; exported: string }>>();

  /** Each file's package directory; and, by package directory, the package directories its code can call into. */
  private readonly packageDirOf = new Map<string, string>();
  private readonly callable = new Map<string, Set<string>>();

  constructor(facts: ProjectFacts, private readonly exportUse: ExportUse, isProduct: (file: string) => boolean) {
    for (const f of facts.files) this.packageDirOf.set(f.path, f.packageDir ?? '');
    this.readPackages(facts.packages);
    for (const s of facts.symbols) {
      const file = s.loc.file;
      this.symbolsOf.set(file, [...(this.symbolsOf.get(file) ?? []), s]);
      this.qualified.add(s.qualifiedName);
      if ((s.kind === 'method' || s.kind === 'function') && isProduct(file)) this.byName.set(s.name, [...(this.byName.get(s.name) ?? []), s]);
    }
    for (const imp of facts.imports) {
      if (!imp.bindings) continue;
      // What is imported only as a type is never called, but says what a value held under it is
      const own = this.bindings.get(imp.file) ?? new Map();
      if (!imp.typeOnly) for (const [local, exported] of Object.entries(imp.bindings)) own.set(local, { imp, exported });
      this.bindings.set(imp.file, own);
      const held = this.holders.get(imp.file) ?? new Map();
      for (const [local, names] of Object.entries(imp.holders ?? {})) {
        for (const name of names) held.set(name, { imp, exported: imp.bindings[local] ?? '*' });
      }
      this.holders.set(imp.file, held);
    }
    for (const call of facts.calls) this.add(call);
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

  /** Whether code in `from` can call a function declared in `to`: same package, a workspace package it depends on, or a file no manifest of the repository describes. */
  private canCall(from: string, to: string): boolean {
    const reach = this.callable.get(this.packageDirOf.get(from) ?? '');
    return reach === undefined || reach.has(this.packageDirOf.get(to) ?? '') || !this.callable.has(this.packageDirOf.get(to) ?? '');
  }

  private add(call: CallFact): void {
    const from = `${call.loc.file}#${call.from}`;
    const targets = this.resolve(call.loc.file, call.from, call.to, call.kind);
    if (targets.length === 0) return;
    const list = this.edges.get(from) ?? [];
    for (const to of targets) if (to !== from) list.push({ to, text: call.to, loc: call.loc });
    this.edges.set(from, list);
  }

  /** The functions a reference written in `file`, inside the function `from`, can reach. */
  resolve(file: string, from: string, to: string, kind: CallFact['kind'] = 'call'): GraphNode[] {
    if (to.includes('#')) return [to];
    const parts = to.split('.');
    const last = parts[parts.length - 1]!;
    if (parts.length === 1) {
      const own = (this.symbolsOf.get(file) ?? []).filter((s) => s.name === to && (s.kind === 'function' || s.kind === 'class'));
      const found = own.length > 0 ? own.map((s) => ({ file, local: s.qualifiedName.slice(file.length + 1), kind: s.kind })) : this.imported(file, to);
      return found.flatMap((d) => this.entry(d.file, d.local, kind));
    }
    const root = parts[0]!;
    const made = this.madeBy(file, parts);
    if (made) return made;
    if (root === 'this') {
      const cls = from.split('.')[0]!;
      const method = `${file}#${cls}.${parts[1]}`;
      if (parts.length === 2 && this.qualified.has(method)) return [method];
      // `this.name` the class does not declare is inherited; `this.a.name`, a member of what it holds: methods either way
      return this.byItsName(file, last, 'method');
    }
    const binding = root !== '' ? this.bindings.get(file)?.get(root) : undefined;
    const targets = binding ? this.exportUse.targetsOf(binding.imp) : [];
    // A member of what a package from outside the repository exports never leads into the repository
    if (binding && targets.length === 0) return [];
    if (binding && parts.length === 2) {
      // `ns.name`: a member of a module imported whole; `Class.name`: a static method of an imported class
      const declared = binding.exported === '*'
        ? targets.flatMap((target) => this.exportUse.declarationsOf(target, last))
        : targets.flatMap((target) => this.exportUse.declarationsOf(target, binding.exported)).map((d) => ({ ...d, local: `${d.local}.${last}` }));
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
    const methods = targets.flatMap((t) => this.exportUse.declarationsOf(t, made.exported))
      .filter((d) => d.kind === 'class').map((d) => `${d.file}#${d.local}.${parts[prefix]}`).filter((node) => this.qualified.has(node));
    return methods.length > 0 ? methods : undefined;
  }

  /** What `name`, imported into `file`, is declared as. */
  private imported(file: string, name: string): Array<{ file: string; local: string }> {
    const binding = this.bindings.get(file)?.get(name);
    if (!binding || binding.exported === '*') return [];
    return this.exportUse.targetsOf(binding.imp).flatMap((target) => this.exportUse.declarationsOf(target, binding.exported));
  }

  /** The function a call of a declaration enters: the function itself, or a class's constructor for a `new`. */
  private entry(file: string, local: string, kind: CallFact['kind']): GraphNode[] {
    const node = `${file}#${local}`;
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
    if (COMMON_METHODS.has(name)) return [];
    const all = (this.byName.get(name) ?? []).filter((s) => this.canCall(file, s.loc.file));
    const methods = all.filter((s) => s.kind === 'method');
    const chosen = methods.length > 0 || only === 'method' ? methods : all;
    return chosen.length > 0 && chosen.length <= MAX_NAMESAKES ? chosen.map((s) => s.qualifiedName) : [];
  }

  /** The calls out of a function that the graph could follow. */
  callsOf(node: GraphNode): readonly GraphEdge[] {
    return this.edges.get(node) ?? [];
  }

  /**
   * Every function reached from the starting ones, each with how it was
   * first reached (breadth first: the fewest calls from a start).
   */
  reachFrom(starts: Iterable<GraphNode>): Map<GraphNode, Reached> {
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
        if (reached.has(edge.to)) continue;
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
