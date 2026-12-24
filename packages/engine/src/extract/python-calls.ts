/**
 * Calls between functions as a Python file writes them, and what each hands
 * on (./ts-calls.ts is TypeScript's): the edges of the call graph before they
 * are resolved.
 */

import { COMMON_METHODS_PYTHON } from '@recurrsive/core';
import type { CallFact, CarriedValue, FactLocation, HandedOnFact, ImportFact, SymbolFact } from '@recurrsive/core';
import { callsWorthResolving } from './ts-calls.js';
import { runsOnce } from './python-blocking.js';
import { argumentsOf, chainOf, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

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

interface Called { to: string; kind: 'call' | 'reference'; args: Array<{ at: number | string; value: SyntaxNode }> }

/** `self.format`, handed over: a method of the object's own. */
const isOwnMember = (e: SyntaxNode): boolean => e.childForFieldName('object')?.type === 'identifier' && chainOf(e)?.startsWith('this.') === true;

/** What a call names, as the call graph follows it. */
type Named = (callee: SyntaxNode) => string | undefined;

/** What a call calls: the function it names, and one it hands over to be called with arguments of its own. */
function calledBy(call: SyntaxNode, named: Named): Called[] {
  const callee = unwrapped(call.childForFieldName('function')!);
  const to = named(callee);
  const args = argumentsOf(call);
  const called: Called[] = to === undefined ? [] : [{ to, kind: 'call', args }];
  const method = to?.slice(to.lastIndexOf('.') + 1) ?? '';
  const later = CALLS_ITS_ARGUMENT.get(method);
  const handed = later === undefined ? undefined : args.find((a) => a.at === later)?.value;
  if (handed && later !== undefined) {
    const fn = named(unwrapped(handed));
    if (fn !== undefined) called.push({ to: fn, kind: 'reference', args: args.flatMap((a) => (typeof a.at === 'string' ? [a] : a.at > later ? [{ at: a.at - later - 1, value: a.value }] : [])) });
  }
  if (callee.type === 'attribute' && CALLED_LATER.has(method)) {
    const fn = named(unwrapped(callee.childForFieldName('object')!));
    if (fn !== undefined) called.push({ to: fn, kind: 'reference', args });
  }
  return called;
}

export class PythonCallRecorder {
  private readonly seen = new Set<string>();

  constructor(private readonly out: CallFacts, private readonly named: Named, private readonly loc: (node: SyntaxNode) => FactLocation) {}

  /** The functions that fill a function's parameters are called when it is. */
  filledBy(name: string, functions: readonly SyntaxNode[]): void {
    for (const fn of functions) this.edge(name, this.named(unwrapped(fn)), 'reference', fn);
  }

  /** A call: the edges it makes. Code at a module's top level runs once, at load, and is no caller. */
  call(node: SyntaxNode, from: string): void {
    const once = runsOnce(node);
    for (const { to, kind } of calledBy(node, this.named)) this.edge(from, to, kind, node, once);
    // A function handed over by its name, to be called: `map(format_row, rows)`, `callback=self.done`
    for (const { value } of argumentsOf(node)) if (value.type === 'identifier' || (value.type === 'attribute' && isOwnMember(value))) this.edge(from, this.named(value), 'reference', node);
  }

  private edge(from: string, to: string | undefined, kind: CallFact['kind'], node: SyntaxNode, once = false): void {
    if (to === undefined || from === '<module>') return;
    // The same call written where it runs each time is another one
    const key = `${from}\0${to}\0${kind}\0${once}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.calls.push({ from, to, kind, ...(once ? { once: true as const } : {}), loc: this.loc(node) });
  }

  /** What a call hands on of request input, or of what the function it is made in was itself handed (see ./ts-calls.ts). */
  handsOn(node: SyntaxNode, from: string, carried: { of(e: SyntaxNode): readonly CarriedValue[] }, says: { guardsUrl(): boolean; sqlIn(e: SyntaxNode): HandedOnFact['sql'] }): void {
    if (from === '<module>') return;
    for (const { to, kind, args } of calledBy(node, this.named)) {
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

  /** The file is read: the calls are cut to those worth resolving. */
  finish(): void {
    this.out.calls = callsWorthResolving(this.out.calls, this.out.symbols, this.out.imports, COMMON_METHODS_PYTHON);
    this.out.handedOn = callsWorthResolving(this.out.handedOn, this.out.symbols, this.out.imports, COMMON_METHODS_PYTHON);
  }
}
