/**
 * Calls between functions as a Python file writes them, and what each hands
 * on (./ts-calls.ts is TypeScript's): the edges of the call graph before they
 * are resolved.
 */

import { COMMON_METHODS_PYTHON } from '@recurrsive/core';
import type { CallFact, CarriedValue, FactLocation, HandedOnFact, ImportFact, SymbolFact } from '@recurrsive/core';
import { callsWorthResolving } from './ts-calls.js';
import { unwrapped } from './python-carried.js';
import { argumentsOf, chainOf, positional } from './python-syntax.js';
import type { PyNode } from './python-tree.js';
import { classIn, dependencyOf, parametersOf } from './python-types.js';

/** What a file's calls are recorded into. */
interface CallFacts {
  calls: CallFact[];
  handedOn: HandedOnFact[];
  symbols: SymbolFact[];
  imports: ImportFact[];
}

/** Functions that call one they are handed, with the arguments after it: which of their own it is. */
const CALLS_ITS_ARGUMENT: ReadonlyMap<string, number> = new Map([
  ['run_in_threadpool', 0], ['to_thread', 0], ['run_sync', 0], ['submit', 0], ['add_task', 0], ['partial', 0], ['start_soon', 0], ['run_in_executor', 1], ['call_soon', 0], ['call_later', 1],
]);
/** A task queue's ways to call a function later with these arguments: `send_report.delay(user_id)`. */
const CALLED_LATER = new Set(['delay', 'send', 'enqueue', 'si', 's']);

interface Called { to: string; kind: 'call' | 'reference'; args: Array<{ at: number | string; value: PyNode }> }

/** `self.format`, handed over: a method of the object's own. */
const isOwnMember = (e: PyNode): boolean => e.childForFieldName('object')?.type === 'identifier' && chainOf(e)?.startsWith('this.') === true;

/** What a call calls: the function it names, and one it hands over to be called with arguments of its own. */
function calledBy(call: PyNode): Called[] {
  const callee = unwrapped(call.childForFieldName('function')!);
  const to = chainOf(callee);
  const args = argumentsOf(call);
  const called: Called[] = to === undefined ? [] : [{ to, kind: 'call', args }];
  const method = to?.slice(to.lastIndexOf('.') + 1) ?? '';
  const later = CALLS_ITS_ARGUMENT.get(method);
  const handed = later === undefined ? undefined : args.find((a) => a.at === later)?.value;
  if (handed && later !== undefined) {
    const fn = chainOf(unwrapped(handed));
    if (fn !== undefined) called.push({ to: fn, kind: 'reference', args: args.flatMap((a) => (typeof a.at === 'string' ? [a] : a.at > later ? [{ at: a.at - later - 1, value: a.value }] : [])) });
  }
  if (callee.type === 'attribute' && CALLED_LATER.has(method)) {
    const fn = chainOf(unwrapped(callee.childForFieldName('object')!));
    if (fn !== undefined) called.push({ to: fn, kind: 'reference', args });
  }
  return called;
}

/** The names a value made of something imported is kept under, and the name that is known by in the file. */
interface Held { name: string; from: string }

export class PythonCallRecorder {
  private readonly seen = new Set<string>();
  /** Names that hold an object, by the name its class, or what made it, has in the file. */
  private readonly holders = new Map<string, Set<string>>();
  /** What the parameters of the function being read are declared as. */
  private declared = new Map<string, string>();

  constructor(private readonly out: CallFacts, private readonly loc: (node: PyNode) => FactLocation) {}

  /** A function is entered: its parameters hold what they are declared as, and those another function fills are filled by a call of it. */
  entered(fn: PyNode, name: string): void {
    this.declared = new Map();
    for (const p of parametersOf(fn)) {
      const fills = dependencyOf(p);
      const by = fills && positional(fills)[0];
      if (by) this.edge(name, chainOf(unwrapped(by)), 'reference', p.node);
      // `service: OrderService = Depends()`, `service=Depends(OrderService)`
      const type = classIn(p.type) ?? (by?.type === 'identifier' ? by.text : undefined);
      if (type === undefined) continue;
      this.declared.set(p.name, type);
      this.keep({ name: p.name, from: type });
    }
  }

  /** A call: the edges it makes. Code at a module's top level runs once, at load, and is no caller. */
  call(node: PyNode, from: string): void {
    for (const { to, kind } of calledBy(node)) this.edge(from, to, kind, node);
    // A function handed over by its name, to be called: `map(format_row, rows)`, `callback=self.done`
    for (const { value } of argumentsOf(node)) if (value.type === 'identifier' || (value.type === 'attribute' && isOwnMember(value))) this.edge(from, chainOf(value), 'reference', node);
  }

  private edge(from: string, to: string | undefined, kind: CallFact['kind'], node: PyNode): void {
    if (to === undefined || from === '<module>') return;
    const key = `${from}\0${to}\0${kind}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.calls.push({ from, to, kind, loc: this.loc(node) });
  }

  /** What a call hands on of request input, or of what the function it is made in was itself handed (see ./ts-calls.ts). */
  handsOn(node: PyNode, from: string, carried: { of(e: PyNode): readonly CarriedValue[] }, says: { guardsUrl(): boolean; sqlIn(e: PyNode): HandedOnFact['sql'] }): void {
    if (from === '<module>') return;
    for (const { to, kind, args } of calledBy(node)) {
      for (const { at, value } of args) {
        const carries = [...carried.of(value)];
        if (carries.length === 0) continue;
        const key = `${from}\0${to}\0${at}\0${JSON.stringify(carries)}`;
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        const sql = says.sqlIn(value);
        this.out.handedOn.push({ from, to, kind: kind === 'reference' ? 'call' : kind, at, carries, ...(sql !== undefined ? { sql } : {}), ...(carries.some((v) => v.leads) && says.guardsUrl() ? { guarded: true as const } : {}), loc: this.loc(node) });
      }
    }
  }

  /** `repo = OrderRepo(db)`, `self.repo = repo`, `with Client() as client`: the name holds what the import made. */
  kept(target: PyNode | null | undefined, value: PyNode | null | undefined, type?: PyNode | null): void {
    const name = target && (target.type === 'identifier' || target.type === 'attribute') ? chainOf(target) : undefined;
    if (name === undefined) return;
    const x = value && unwrapped(value);
    const from = classIn(type) ?? (x?.type === 'call' ? chainOf(x.childForFieldName('function')!) : x?.type === 'identifier' ? this.declared.get(x.text) : undefined);
    if (from !== undefined) this.keep({ name, from });
  }

  private keep({ name, from }: Held): void {
    const root = from.split('.')[0]!;
    const names = this.holders.get(root) ?? new Set();
    this.holders.set(root, names.add(name));
  }

  /** The file is read: each import learns the names that hold what it made, and the calls are cut to those worth resolving. */
  finish(): void {
    for (const imp of this.out.imports) {
      const held = Object.keys(imp.bindings ?? {}).filter((local) => this.holders.has(local));
      if (held.length > 0) imp.holders = Object.fromEntries(held.map((local) => [local, [...this.holders.get(local)!].sort()]));
    }
    for (const s of this.out.symbols) {
      const held = s.kind === 'class' ? this.holders.get(s.name) : undefined;
      if (held) s.heldAs = [...held].sort();
    }
    this.out.calls = callsWorthResolving(this.out.calls, this.out.symbols, this.out.imports, COMMON_METHODS_PYTHON);
    this.out.handedOn = callsWorthResolving(this.out.handedOn, this.out.symbols, this.out.imports, COMMON_METHODS_PYTHON);
  }
}
