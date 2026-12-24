/**
 * The files of a Go project, joined. A package is a directory: its files use
 * one another's names with nothing written, and an import names the
 * directory by the path of the module it is in (`go.mod`). Every use is led
 * here to the file that declares what is used, so that a file is known to
 * depend on that file, and not on a directory.
 */

import { posix } from 'node:path';
import type { EndpointFact, EnvVarFact, FactLocation, ImportFact, ModuleObjectFact, OutboundCallFact, PackageFact, RequestHookFact, SymbolFact } from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';
import { withoutPassedOn } from './env-given.js';
import type { EnvAsked, EnvReader } from './go-env.js';

/** What a file of a Go package gives the others, and what it takes from them. */
export interface GoFileFact {
  file: string;
  /** The name after `package`. */
  package: string;
  /** What its top level declares, methods as `Type.name`. */
  declares: string[];
  /** Names it uses and does not declare, but for those of the packages it imports: another file of its package declares them. */
  uses: string[];
  /** The functions that take the name of a variable of the environment, by which argument names it. */
  readsEnv: EnvReader[];
  /** Variables read through a function, or by a name, that another file may declare. */
  asksEnv: EnvAsked[];
  /** The constants that hold a text that can be a variable's name. */
  constants: Record<string, string>;
  /** It gives the client every request is sent by when no other is named a limit of its own, or puts another in its place. */
  setsSharedClient?: true;
  /** The requests it sends by that client. */
  sharedClient: string[];
  /** The types whose methods answer requests that no route names, as the file names them, or what makes one, and what runs them: `the remote call`, `the GraphQL field`. */
  serves: Array<{ type: string; by: string; loc: FactLocation }>;
}

/** What is joined, in place. */
interface GoFacts {
  imports: ImportFact[];
  envVars: EnvVarFact[];
  endpoints: EndpointFact[];
  outbound: OutboundCallFact[];
  requestHooks: RequestHookFact[];
  symbols: readonly SymbolFact[];
  goFiles: readonly GoFileFact[];
}

const dirOf = (file: string): string => (file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '');
const isTestFile = (file: string): boolean => file.endsWith('_test.go');

export class GoPackages {
  private readonly files = new Map<string, GoFileFact>();
  private readonly inDir = new Map<string, GoFileFact[]>();
  /** The files of a directory that declare each name: several, when each is built for another system. */
  private readonly declaring = new Map<string, Map<string, GoFileFact[]>>();
  /** The modules of the repository, the longest path first. */
  private readonly modules: ReadonlyArray<{ path: string; dir: string; requires: readonly string[] }>;

  constructor(files: readonly GoFileFact[], packages: readonly PackageFact[]) {
    for (const f of files) {
      this.files.set(f.file, f);
      addUnder(this.inDir, dirOf(f.file), f);
    }
    this.modules = packages.filter((p) => p.ecosystem === 'go' && p.name).map((p) => ({ path: p.name!, dir: p.dir, requires: Object.keys(p.dependencies).sort((a, b) => b.length - a.length) }))
      .sort((a, b) => b.path.length - a.path.length);
  }

  /** The directory of the repository an import names, when it names one that holds Go code. */
  private directoryOf(path: string): string | undefined {
    const module = this.modules.find((m) => path === m.path || path.startsWith(`${m.path}/`));
    if (!module) return undefined;
    const dir = posix.join(module.dir, path.slice(module.path.length));
    const at = dir === '.' ? '' : dir.replace(/^\/|\/$/g, '');
    return this.inDir.has(at) ? at : undefined;
  }

  /** The files of a directory's package that declare a name, as another file sees them: a test's own names are the tests'. */
  private declaringIn(dir: string, name: string, seenFrom: string): GoFileFact[] {
    let names = this.declaring.get(dir);
    if (!names) {
      this.declaring.set(dir, names = new Map());
      for (const f of this.inDir.get(dir) ?? []) for (const declared of f.declares) addUnder(names, declared, f);
    }
    const own = this.files.get(seenFrom);
    return (names.get(name) ?? []).filter((f) => f.file !== seenFrom && (isTestFile(seenFrom) ? dir !== dirOf(seenFrom) || f.package === own?.package : !isTestFile(f.file)));
  }

  /** The module an import from outside the repository is of: what the nearest `go.mod` requires, or what the host's paths look like. */
  private moduleOutside(file: string, path: string): string {
    const near = this.modules.filter((m) => m.dir === '' || file.startsWith(`${m.dir}/`)).sort((a, b) => b.dir.length - a.dir.length);
    const required = near.flatMap((m) => m.requires).find((r) => path === r || path.startsWith(`${r}/`));
    return required ?? path.split('/').slice(0, 3).join('/');
  }

  // ── Imports ──────────────────────────────────────────────────────────────

  /** Leads every import of a Go file to what it names, and adds what the files of one package use of each other. */
  join(facts: GoFacts): void {
    const more: ImportFact[] = [];
    for (const imp of facts.imports) {
      if (!this.files.has(imp.file)) continue;
      const dir = this.directoryOf(imp.specifier);
      if (dir === undefined) {
        if (imp.kind === 'package') imp.packageName = this.moduleOutside(imp.file, imp.specifier);
        continue;
      }
      imp.kind = 'relative';
      delete imp.packageName;
      const [first, ...rest] = this.targets(dir, imp);
      if (!first) continue;
      for (const { file, names } of rest) more.push({ ...imp, resolved: file, names });
      Object.assign(imp, { resolved: first.file, names: first.names });
    }
    for (const f of this.files.values()) appendAll(more, this.withinPackage(f));
    appendAll(facts.imports, more);
    this.variables(facts);
    this.sharedClient(facts.outbound);
    this.services(facts);
  }

  /** The methods of a type that serves a protocol (gRPC, Connect, GraphQL): a request runs each, and hands it what was sent. */
  private services(facts: GoFacts): void {
    const served = [...this.files.values()].flatMap((f) => (isTestFile(f.file) ? [] : f.serves.map((s) => ({ ...s, file: f.file }))));
    if (served.length === 0) return;
    const inDir = new Map<string, SymbolFact[]>();
    for (const s of facts.symbols) if (this.files.has(s.loc.file) && !isTestFile(s.loc.file)) addUnder(inDir, dirOf(s.loc.file), s);
    const nameOf = (s: SymbolFact): string => s.qualifiedName.slice(s.loc.file.length + 1);
    const done = new Set<string>();
    for (const { type, by, loc, file } of served) {
      const dot = type.indexOf('.');
      const of = dot < 0 ? undefined : facts.imports.find((i) => i.file === file && i.resolved !== undefined && i.bindings?.[type.slice(0, dot)] !== undefined)?.resolved;
      if (dot >= 0 && of === undefined) continue;
      const beside = inDir.get(dirOf(of ?? file)) ?? [];
      const named = type.slice(dot + 1);
      // `RegisterItemsServer(server, NewItems(db))`: what makes one says its type
      const own = beside.find((s) => nameOf(s) === named && s.kind === 'function')?.returns ?? named;
      for (const s of beside) {
        const name = nameOf(s);
        if (s.kind !== 'method' || !s.exported || !name.startsWith(`${own}.`) || done.has(s.qualifiedName)) continue;
        const inputs = inputsOf(s, by);
        if (inputs.length === 0) continue;
        done.add(s.qualifiedName);
        facts.requestHooks.push({ hook: `${by} ${name}`, handler: s.qualifiedName, inputParameters: inputs, loc });
      }
    }
  }

  /** A program that gives the client all its packages share a limit has it for all of them: what a request by it waits for is not known then. */
  private sharedClient(outbound: OutboundCallFact[]): void {
    if (![...this.files.values()].some((f) => f.setsSharedClient && !isTestFile(f.file))) return;
    const by = new Set([...this.files.values()].flatMap((f) => f.sharedClient));
    for (const o of outbound) if (by.has(o.id)) o.timeout = 'unknown';
  }

  /** The files of a directory an import takes something of, each with what; the package's first file when none of it can be told. */
  private targets(dir: string, imp: ImportFact): Array<{ file: string; names: string[] }> {
    const by = new Map<string, string[]>();
    for (const name of imp.names ?? []) for (const f of this.declaringIn(dir, name, imp.file)) addUnder(by, f.file, name);
    if (by.size > 0) return [...by].map(([file, names]) => ({ file, names }));
    const first = (this.inDir.get(dir) ?? []).map((f) => f.file).filter((file) => !isTestFile(file)).sort()[0];
    return first === undefined ? [] : [{ file: first, names: imp.names ?? [] }];
  }

  /** The files of its own package a file uses the names of. */
  private withinPackage(f: GoFileFact): ImportFact[] {
    const by = new Map<string, string[]>();
    for (const name of f.uses) for (const other of this.declaringIn(dirOf(f.file), name, f.file)) addUnder(by, other.file, name);
    return [...by].map(([file, names]) => ({ file: f.file, specifier: '.', kind: 'relative', resolved: file, samePackage: true, typeOnly: false, dynamic: false, names, loc: { file: f.file, line: 1, column: 1 } }));
  }

  // ── The environment ──────────────────────────────────────────────────────

  /** What the name a file has for something of the project's is: the files that declare it, and its name there (`getEnv`, `config.TokenName`). */
  private namedBy(file: string, asked: string, imported: ReadonlyMap<string, string>): { files: GoFileFact[]; name: string } {
    const [root, member] = asked.split('.');
    const path = member === undefined ? undefined : imported.get(`${file}\0${root!}`);
    const dir = path === undefined ? dirOf(file) : this.directoryOf(path);
    const name = path === undefined ? asked : member!;
    const own = path === undefined ? this.files.get(file) : undefined;
    return { files: dir === undefined ? [] : [...(own ? [own] : []), ...this.declaringIn(dir, name, file)], name };
  }

  /**
   * The variables read through the project's own functions (`getEnv("PORT",
   * "8080")`, `getEnvAsInt`, which hands the name on to it), or by a name a
   * constant holds, wherever either is.
   */
  private variables(facts: GoFacts): void {
    const files = [...this.files.values()].filter((f) => f.asksEnv.length > 0 || f.readsEnv.length > 0);
    if (files.length === 0) return;
    const imported = new Map(facts.imports.flatMap((i) => (this.files.has(i.file) && !i.samePackage ? Object.keys(i.bindings ?? {}).map((local) => [`${i.file}\0${local}`, i.specifier] as const) : [])));
    const reads = this.readers(files, imported);
    const workedOut = new Set<EnvVarFact>();
    for (const f of files) {
      for (const { to, at, kept, name, worksOut, ...asked } of f.asksEnv) {
        const by = to === undefined ? undefined : this.namedBy(f.file, to, imported);
        if (by && !by.files.some((d) => reads.has(`${d.file}#${by.name}#${at}`))) continue;
        const held = kept === undefined ? undefined : this.namedBy(f.file, kept, imported);
        const text = name ?? held?.files.map((d) => d.constants[held.name]).find((t) => t !== undefined);
        if (text === undefined) continue;
        const variable: EnvVarFact = { name: text, ...asked };
        facts.envVars.push(variable);
        if (worksOut) workedOut.add(variable);
      }
    }
    facts.envVars = withoutPassedOn(facts.envVars, workedOut);
  }

  /** The functions that read the variable they are handed the name of, each with which argument names it: themselves, or by those they hand it to. */
  private readers(files: readonly GoFileFact[], imported: ReadonlyMap<string, string>): Set<string> {
    const reads = new Set<string>();
    const waiting = new Map<string, string[]>();
    const found = files.flatMap((f) => f.readsEnv.flatMap((r) => (r.handsTo ? [] : [`${f.file}#${r.name}#${r.at}`])));
    for (const f of files) {
      for (const r of f.readsEnv) {
        if (!r.handsTo) continue;
        const { files: declaring, name } = this.namedBy(f.file, r.handsTo.to, imported);
        for (const d of declaring) addUnder(waiting, `${d.file}#${name}#${r.handsTo.at}`, `${f.file}#${r.name}#${r.at}`);
      }
    }
    for (let reader = found.pop(); reader !== undefined; reader = found.pop()) {
      if (reads.has(reader)) continue;
      reads.add(reader);
      appendAll(found, waiting.get(reader) ?? []);
    }
    return reads;
  }
}

/** What runs the methods of a type that serves a protocol, in words. */
export const REMOTE_CALL = 'the remote call';
export const GRAPHQL_FIELD = 'the GraphQL field';

/** The parameters of a method that are what was sent: the message of a remote call, not its context nor the stream it answers on; every argument of a field. */
function inputsOf(method: SymbolFact, by: string): number[] {
  const all = method.parameters ?? [];
  if (by === GRAPHQL_FIELD) return all.length > 0 ? all.flatMap((p, at) => (p.plain ? [] : [at])) : Array.from({ length: Math.max(0, method.parameterCount - 1) }, (_, i) => i + 1);
  return all.flatMap((p, at) => (p.type === undefined || p.plain || /Server$/.test(p.type) ? [] : [at]));
}

/** What a Go type keeps under each of its fields (`Server.store`), and what a function gives (`NewStore`): an object, wherever the project names it. */
export function heldByTypes(symbols: readonly SymbolFact[]): ModuleObjectFact[] {
  return symbols.filter((s) => s.loc.file.endsWith('.go')).flatMap((s) => {
    const name = s.qualifiedName.slice(s.loc.file.length + 1);
    return [...(s.returns !== undefined ? [{ name, of: s.returns, loc: s.loc }] : []), ...(s.fields ?? []).flatMap((f) => (f.type === undefined ? [] : [{ name: `${name}.${f.name}`, of: f.type, loc: s.loc }]))];
  });
}
