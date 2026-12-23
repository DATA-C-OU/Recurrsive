/**
 * Where request data ends up in a project: from the function that reads it, through the calls that hand it on, to the
 * query, the command or the address it is written into, whatever files lie
 * between.
 *
 * What a function does with a value is read once, in its own file
 * ({@link CarriedValue}): what its calls hand on, what is in the text of its
 * queries, what it gives back. Here those readings are joined by the call
 * graph. A value is followed only where the code says where it goes: into a
 * parameter of a function the graph resolves the call to, as a whole or
 * under the property of an object written in the call; and out of a
 * function that is seen to give it back. What a package or a function
 * nobody can resolve made of it is not followed, so a report says how the
 * data gets there and nothing is guessed; no report says nothing.
 */

import { addUnder, isItem, leftAfterReading, plural, routeName } from '@recurrsive/core';
import type { ArgumentPlace, CarriedValue, DangerousCallFact, EndpointFact, FactLocation, HandedOnFact, OutboundCallFact, ProjectFacts } from '@recurrsive/core';
import type { FactIndex } from './framework.js';
import type { GraphNode } from './call-graph.js';

type CallThrough = NonNullable<CarriedValue['through']>[number];

/** What is asked of a value where it arrives: that it is in the text, or that it decides a URL's host. */
type Question = 'text' | 'host';

/** Request data in a parameter of a function (or one property of what it is handed there), and how it got in. */
interface Arrived {
  node: GraphNode;
  at: number;
  property?: string;
  /** What of it is never text someone chose, by the types a framework held it to: `limit`, `page.size`. */
  plain?: readonly string[];
  /** On the way it was written into SQL, which is where the query is reported. */
  built: boolean;
  /** What the request's data was read in, in words: a route, or a function. */
  entry: string;
  /** The call that handed it in; none for a parameter the framework fills from the request. */
  via?: { from?: Arrived; call: string };
}

/** What a function reached by a call does with one of its arguments. */
type Says = 'keeps' | 'gives' | 'unknown';

/** A path deeper than this is not followed: a function that puts what it is handed into an object, and hands it to itself, would lengthen it forever. */
const MOST_NAMES = 4;

/** Request data is followed into this many different places of what one parameter is handed: past them, functions that wrap a value in one object after another in circles would find a new place each time round. */
const MOST_ARRIVALS = 64;

/** A function that gives back what another gives is followed this many functions down. */
const MOST_GIVEN = 8;

/** The first name of a path. */
const first = (path: string): string => path.split('.', 1)[0]!;

const place = (node: GraphNode, at: number): string => `${node}\0${at}`;

const whole = (node: GraphNode, at: number, property: string | undefined): string => `${place(node, at)}\0${property ?? ''}`;

/** Whether what is read of a value (`limit` of a body) is one of its parts that is never text someone chose. */
const isPlainPart = (plain: readonly string[] | undefined, read: string | undefined): boolean => read !== undefined && plain?.some((p) => read === p || read.startsWith(`${p}.`)) === true;

/** What of a value's part is never text someone chose, by what is of the whole. */
const plainIn = (plain: readonly string[] | undefined, read: string | undefined, under: string | undefined): readonly string[] => {
  const left = read === undefined ? plain ?? [] : (plain ?? []).flatMap((p) => (p.startsWith(`${read}.`) ? [p.slice(read.length + 1)] : []));
  return under === undefined ? left : left.map((p) => `${under}.${p}`);
};

/** How a call was written, in a chain a person reads: `runSearch()`, `this.store.find()`. */
const asCall = (to: string): string => `${to.replace(/^\./, '…')}()`;

/** The last name of a function as the graph names it; undefined when it has none of its own. */
function nameOf(from: string): string | undefined {
  const last = from.split('.').pop()!;
  return last.startsWith('<') ? undefined : last;
}

function reached<T extends object>(call: T, here: boolean, elsewhere: () => string[] | undefined): Array<Reached<T>> {
  if (here) return [{ ...call }];
  const chain = elsewhere();
  return chain ? [{ ...call, chain }] : [];
}

export class RequestData {
  private readonly arrivals = new Map<Question, Map<string, Arrived[]>>();
  /** What each function hands on, by the parameter it was handed itself. */
  private handedFrom: Map<string, Array<{ call: HandedOnFact; value: CarriedValue }>> | undefined;
  private routes: Map<GraphNode, EndpointFact> | undefined;

  constructor(private readonly facts: ProjectFacts, private readonly ix: FactIndex) {}

  /** The calls whose text holds request data: read in the function that makes the call, or handed to it from where it is read. */
  reachesText(calls: readonly DangerousCallFact[]): Array<Reached<DangerousCallFact>> {
    return calls.flatMap((d) => reached(d, this.inText(d), () => this.chainToText(d)));
  }

  /**
   * The queries request data is written into. Where the text is run it is
   * read; where it is built and handed to a function that runs it as it
   * comes, it is reported where it is built, which is where it is fixed. A
   * query a function was handed whole is one the request wrote when nothing
   * on the way built it.
   */
  queries(product: (file: string) => boolean): Array<Reached<DangerousCallFact>> {
    const run = this.facts.dangerous.filter((d) => product(d.loc.file) && (d.kind === 'sql_interpolation' || d.kind === 'sql_handed'));
    const at = (loc: FactLocation): string => `${loc.file}:${loc.line}:${loc.column}`;
    const read = new Set(run.filter((d) => d.kind === 'sql_interpolation').map((d) => at(d.loc)));
    const built = this.facts.handedOn.filter((c) => c.sql !== undefined && product(c.loc.file) && !read.has(at(c.sql.loc)) && this.runsAsQuery(c)).map((c): DangerousCallFact => ({
      kind: 'sql_interpolation', dynamic: true, inputDerived: c.carries.some((v) => !v.parameter), carries: c.carries.filter((v) => v.under === undefined), runsIn: c.from, snippet: c.sql!.text, loc: c.sql!.loc,
    }));
    return this.reachesText([...run, ...built]);
  }

  /** The outbound calls whose host request data decides, unless a function on the way checks it. One through the project's own `fetch` is followed into it, where the request is made. */
  reachesHost(calls: readonly OutboundCallFact[]): Array<Reached<OutboundCallFact>> {
    return calls.flatMap((o) => (o.targetGuarded || o.own ? [] : reached(o, this.decidesHost(o), () => this.chainToHost(o))));
  }

  /**
   * Whether request input read in the function itself is in the text of a
   * call. What it was only handed to is followed: a function of the project
   * that returns text of its own (placeholders, a column of its own table)
   * keeps the input out of it. A function that is not the project's, or that
   * writes what it was handed into what it returns, does not.
   */
  private inText(d: DangerousCallFact): boolean {
    if (!d.inputDerived || !d.carries) return d.inputDerived;
    return this.own(d.carries, d.loc.file, d.runsIn, 'text');
  }

  /** Whether request input read in the function itself decides the host an outbound call goes to. */
  private decidesHost(o: OutboundCallFact): boolean {
    if (!o.targetFromInput || !o.targetCarries) return o.targetFromInput === true;
    return this.own(o.targetCarries, o.loc.file, o.runsIn, 'host');
  }

  private own(values: readonly CarriedValue[], file: string, from = '', question: Question): boolean {
    return values.some((v) => !v.parameter && !(question === 'text' && v.shaped) && !(v.through ?? []).some((c) => this.says(c, file, from, question) === 'keeps'));
  }

  /** How request data read elsewhere gets into the text of a call, step by step; undefined when it is not seen to. */
  private chainToText(d: DangerousCallFact): string[] | undefined {
    return this.chainTo(d.carries, d.loc.file, d.runsIn, 'text', d.kind !== 'sql_handed');
  }

  /** The same, for the host of an outbound call; a function on the way that checks a URL's host ends it. */
  private chainToHost(o: OutboundCallFact): string[] | undefined {
    return this.chainTo(o.targetCarries, o.loc.file, o.runsIn, 'host');
  }

  private chainTo(values: readonly CarriedValue[] | undefined, file: string, from: string | undefined, question: Question, built = true): string[] | undefined {
    for (const v of values ?? []) {
      if (!v.parameter || !this.givenBack(v, file, from ?? '', question)) continue;
      for (const arrived of this.arrivedIn(question).get(place(`${file}#${v.parameter.of}`, v.parameter.at)) ?? []) {
        if (leftAfterReading(arrived.property, v.parameter.property) !== '' || isPlainPart(arrived.plain, v.parameter.property) || (arrived.built && !built)) continue;
        const chain: string[] = [];
        for (let a: Arrived | undefined = arrived; a; a = a.via?.from) {
          if (a.via) chain.unshift(asCall(a.via.call));
          if (!a.via?.from) chain.unshift(a.entry);
        }
        return chain;
      }
    }
    return undefined;
  }

  // ── Queries handed over whole ─────────────────────────────────────────────

  private queryParameters: Set<string> | undefined;

  /** Whether the function a call reaches runs what it is handed there as a query, itself or by handing it on as it came. */
  private runsAsQuery(call: HandedOnFact): boolean {
    this.queryParameters ??= this.readQueryParameters();
    const run = this.queryParameters;
    return this.ix.callGraph.resolve(call.loc.file, call.from, call.to, call.kind).some((node) => { const at = this.position(node, call.at); return at !== undefined && run.has(whole(node, at, undefined)); });
  }

  private readQueryParameters(): Set<string> {
    const run = new Set<string>();
    const queue: string[] = [];
    const add = (file: string, v: CarriedValue): void => {
      if (!v.parameter || !v.itself || v.through) return;
      const key = whole(`${file}#${v.parameter.of}`, v.parameter.at, v.parameter.property);
      if (!run.has(key)) { run.add(key); queue.push(key); }
    };
    for (const d of this.facts.dangerous) if (d.kind === 'sql_handed') for (const v of d.carries ?? []) add(d.loc.file, v);
    if (run.size === 0) return run;
    // Who hands its own parameter, as it came, to each parameter of each function
    const handedAs = new Map<string, Array<{ file: string; value: CarriedValue }>>();
    for (const call of this.facts.handedOn) {
      const own = call.carries.filter((v) => v.parameter && v.itself && !v.through);
      if (own.length === 0) continue;
      for (const node of this.ix.callGraph.resolve(call.loc.file, call.from, call.to, call.kind)) {
        const at = this.position(node, call.at);
        if (at !== undefined) for (const value of own) addUnder(handedAs, whole(node, at, value.under), { file: call.loc.file, value });
      }
    }
    for (let i = 0; i < queue.length; i++) for (const { file, value } of handedAs.get(queue[i]!) ?? []) add(file, value);
    return run;
  }

  // ── Between functions ────────────────────────────────────────────────────

  /** The parameter an argument is handed as: the one at its position, or the one of its name; undefined when the function declares none. */
  private position(node: GraphNode, at: ArgumentPlace): number | undefined {
    if (typeof at === 'number') return at;
    const found = this.ix.symbol(node)?.parameters?.findIndex((p) => p.name === at) ?? -1;
    return found < 0 ? undefined : found;
  }

  /** Every parameter request data arrives in, found breadth first: by the fewest calls from where it was read. */
  private arrivedIn(question: Question): ReadonlyMap<string, Arrived[]> {
    const known = this.arrivals.get(question);
    if (known) return known;
    const arrivals = new Map<string, Arrived[]>();
    this.arrivals.set(question, arrivals);
    const queue: Arrived[] = [];
    const arrive = (a: Arrived): void => {
      const there = arrivals.get(place(a.node, a.at)) ?? [];
      if (there.length >= MOST_ARRIVALS) return;
      // Data known to be anywhere in what is handed there is in each of its properties too
      if (there.length >= MOST_ARRIVALS) return;
      if (there.some((b) => (b.property === undefined || b.property === a.property) && b.built === a.built && (b.plain ?? []).every((p) => a.plain?.includes(p)))) return;
      addUnder(arrivals, place(a.node, a.at), a);
      queue.push(a);
    };
    this.readInHandlers(arrive);
    for (const call of this.facts.handedOn) {
      if (!this.followed(call, question)) continue;
      for (const v of call.carries) {
        if (v.parameter || !this.answers(call) || !this.passes(v, call, question)) continue;
        this.handIn(call, v.under, { entry: this.entryOf(call) }, arrive);
      }
    }
    for (let i = 0; i < queue.length; i++) this.handOn(queue[i]!, question, arrive);
    return arrivals;
  }

  /** The parameters a framework fills from the request itself: a handler's (NestJS's `@Body() dto`, FastAPI's), and those of the functions a request runs before it. */
  private readInHandlers(arrive: (a: Arrived) => void): void {
    const graph = this.ix.callGraph;
    for (const e of this.facts.endpoints) {
      if (!e.handler || !e.inputParameters) continue;
      for (const node of graph.resolve(e.loc.file, '', e.handler)) for (const at of e.inputParameters) this.fill(node, at, routeName(e), arrive);
    }
    for (const hook of this.facts.requestHooks) {
      if (!hook.handler || !(hook.filled || hook.inputParameters)) continue;
      for (const node of graph.resolve(hook.loc.file, '', hook.handler)) {
        const parameters = this.ix.symbol(node)?.parameters ?? [];
        const inputs = hook.inputParameters ?? parameters.flatMap((p, at) => (p.plain ? [] : [at]));
        const name = nameOf(node.slice(node.indexOf('#') + 1));
        for (const at of inputs) this.fill(node, at, hook.filled && name !== undefined ? `${name}(), which requests run first` : hook.hook, arrive);
      }
    }
  }

  /**
   * One parameter filled from the request, held to its type: one that lists
   * its values carries nothing, and the fields of a class are what their own
   * types say. A type that names no class of the project may be another
   * function's to fill (`CurrentUser = Annotated[…]`), and is not taken for
   * the request's.
   */
  private fill(node: GraphNode, at: number, entry: string, arrive: (a: Arrived) => void): void {
    const type = this.ix.symbol(node)?.parameters?.[at]?.type;
    if (type === undefined) return arrive({ node, at, built: false, entry });
    const cls = this.ix.callGraph.classNamed(node.slice(0, node.indexOf('#')), type);
    if (cls === undefined || this.ix.symbol(cls)?.enumerates) return;
    const plain = this.plainFields(cls);
    arrive({ node, at, built: false, entry, ...(plain.length > 0 ? { plain } : {}) });
  }

  /** The parts of a class's objects that are never text someone chose, by the types it and the classes it is made from declare. */
  private plainFields(cls: GraphNode, within: readonly GraphNode[] = []): string[] {
    const symbol = this.ix.symbol(cls);
    if (!symbol || within.includes(cls) || within.length >= MOST_NAMES) return [];
    const file = symbol.loc.file;
    const named = (name: string): GraphNode | undefined => this.ix.callGraph.classNamed(file, name);
    const own = (symbol.fields ?? []).flatMap((f): string[] => {
      const type = f.type === undefined ? undefined : named(f.type);
      if (f.plain || (type !== undefined && this.ix.symbol(type)?.enumerates)) return [f.name];
      return type === undefined ? [] : this.plainFields(type, [...within, cls]).map((p) => `${f.name}.${p}`);
    });
    const inherited = (symbol.extends ?? []).flatMap((name) => { const base = named(name); return base === undefined ? [] : this.plainFields(base, [...within, cls]); });
    // What the class declares again takes the place of what it inherits
    const again = new Set((symbol.fields ?? []).filter((f) => !f.plain).map((f) => f.name));
    return [...new Set([...own, ...inherited.filter((p) => !again.has(first(p)))])];
  }

  /** Request data in a parameter goes on into every call that hands it further. */
  private handOn(arrived: Arrived, question: Question, arrive: (a: Arrived) => void): void {
    this.handedFrom ??= this.byParameter();
    for (const { call, value } of this.handedFrom.get(place(arrived.node, arrived.at)) ?? []) {
      if (!this.followed(call, question) || !this.passes(value, call, question)) continue;
      const left = leftAfterReading(arrived.property, value.parameter!.property);
      if (left === undefined || isPlainPart(arrived.plain, value.parameter!.property)) continue;
      // An object is handed on with the data somewhere in it: only as it came, and still at that place
      if (left !== '' && (!value.itself || value.through || value.except?.includes(first(left)))) continue;
      this.handIn(call, [value.under, left].filter(Boolean).join('.') || undefined, { from: arrived }, arrive, value.itself && !value.through ? plainIn(arrived.plain, value.parameter!.property, value.under) : []);
    }
  }

  private handIn(call: HandedOnFact, property: string | undefined, came: { from: Arrived } | { entry: string }, arrive: (a: Arrived) => void, plain: readonly string[] = []): void {
    if (property !== undefined && property.split('.').length > MOST_NAMES) return;
    const from = 'from' in came ? came.from : undefined;
    for (const node of this.ix.callGraph.resolve(call.loc.file, call.from, call.to, call.kind)) {
      const at = this.position(node, call.at);
      if (at === undefined) continue;
      arrive({ node, at, ...(property !== undefined ? { property } : {}), ...(plain.length > 0 ? { plain } : {}), built: call.sql !== undefined || from?.built === true, entry: 'entry' in came ? came.entry : came.from.entry, via: { ...(from ? { from } : {}), call: call.to } });
    }
  }

  private byParameter(): Map<string, Array<{ call: HandedOnFact; value: CarriedValue }>> {
    const by = new Map<string, Array<{ call: HandedOnFact; value: CarriedValue }>>();
    for (const call of this.facts.handedOn) for (const value of call.carries) if (value.parameter) addUnder(by, place(`${call.loc.file}#${value.parameter.of}`, value.parameter.at), { call, value });
    return by;
  }

  private served: ReadonlyMap<GraphNode, unknown> | undefined;

  /**
   * Whether a function that reads something called a request answers one: a
   * route or a request hook runs it. In a package that serves requests by
   * routes nobody could read, its own word is taken.
   */
  private answers(call: HandedOnFact): boolean {
    const graph = this.ix.callGraph;
    this.served ??= graph.reachFrom([...this.routeOf().keys(), ...graph.startsOf(this.facts.requestHooks).keys()]);
    return this.served.has(`${call.loc.file}#${call.from}`) || (!this.ix.hasRoutes(call.loc.file) && this.ix.servesRequests(call.loc.file));
  }

  private routeOf(): Map<GraphNode, EndpointFact> {
    return this.routes ??= this.ix.callGraph.startsOf(this.facts.endpoints);
  }

  /** Whether what a call hands on is followed: product code that runs on a server and, for a host, does not check it first. */
  private followed(call: HandedOnFact, question: Question): boolean {
    return this.ix.isProduct(call.loc.file) && !(question === 'host' && call.guarded) && !this.ix.isClientCode(call.loc);
  }

  private passes(v: CarriedValue, call: HandedOnFact, question: Question): boolean {
    return this.givenBack(v, call.loc.file, call.from, question);
  }

  /** Where the request's data is read, in words: the route its function answers, or the function. */
  private entryOf(call: HandedOnFact): string {
    const route = this.routeOf().get(`${call.loc.file}#${call.from}`);
    const name = nameOf(call.from);
    return route ? routeName(route) : name !== undefined ? `${name}() in ${call.loc.file}` : `${call.loc.file}:${call.loc.line}`;
  }

  // ── Through what a call gives back ───────────────────────────────────────

  /** Whether a value is still there after every call it came through, as each function reached is seen to give it back. */
  private givenBack(v: CarriedValue, file: string, from: string, question: Question, deep = MOST_GIVEN): boolean {
    return (question === 'text' ? !v.shaped : v.leads === true) && (v.through ?? []).every((c) => this.says(c, file, from, question, deep) === 'gives');
  }

  private readonly said = new Map<string, Says>();

  /**
   * What the functions a call reaches do with what it hands them: all keep
   * it out of what they give back, one is seen to give it back, or nobody
   * can say. A function that gives back what the next one gives is followed
   * `deep` functions down. Each question is answered once for each depth, so
   * functions that call one another in circles cost no more than others, and
   * the answer does not depend on which was asked first.
   */
  private says(c: CallThrough, file: string, from: string, question: Question, deep = MOST_GIVEN): Says {
    const reached = this.ix.callGraph.resolve(file, from, c.to);
    if (reached.length === 0) return 'unknown';
    const each = reached.map((node): Says => {
      const key = `${node}\0${c.at}\0${c.property ?? ''}\0${c.gives ?? ''}\0${question}\0${deep}`;
      let said = this.said.get(key);
      if (said === undefined) this.said.set(key, said = this.functionSays(node, c, question, deep));
      return said;
    });
    return each.includes('gives') ? 'gives' : each.every((s) => s === 'keeps') ? 'keeps' : 'unknown';
  }

  private functionSays(node: GraphNode, c: CallThrough, question: Question, deep: number): Says {
    const fn = this.ix.symbol(node);
    if (fn?.ownText?.includes('') || (c.gives !== undefined && fn?.ownText?.includes(first(c.gives)))) return 'keeps';
    if (!fn?.givesBack || deep === 0) return 'unknown';
    const own = node.slice(node.indexOf('#') + 1);
    const at = this.position(node, c.at);
    // What is read by a name is what the function gave that name, when it gave one something
    const name = c.gives === undefined ? undefined : first(c.gives);
    const named = name !== undefined && !isItem(name) && fn.givesBack.some((v) => v.under !== undefined && first(v.under) === name);
    const back = fn.givesBack.filter((v) => {
      if (named && v.under === undefined) return false;
      if (at === undefined || v.parameter?.at !== at) return false;
      const left = leftAfterReading(c.property, v.parameter.property);
      if (left === undefined || (left !== '' && (!v.itself || v.except?.includes(first(left))))) return false;
      return leftAfterReading([v.under, left].filter(Boolean).join('.') || undefined, c.gives) === '';
    });
    if (back.length === 0) return 'unknown';
    if (back.some((v) => this.givenBack(v, fn.loc.file, own, question, deep - 1))) return 'gives';
    // Seen in what it returns, and never where a URL's host is decided: a path after the project's own address
    return question === 'host' && back.every((v) => !v.leads) ? 'keeps' : 'unknown';
  }
}

/** Something request data is found to reach, with how it gets there when it was read in another function. */
export type Reached<T> = T & { chain?: string[] };

/** How the request's data gets there, as a sentence of a finding: the first way found, and how many more there are. */
export function saysHow(reached: ReadonlyArray<{ chain?: string[] }>): string {
  const [way, ...others] = reached.flatMap((r) => (r.chain ? [r.chain] : []));
  if (!way) return '';
  const [entry, ...calls] = way;
  const more = others.length > 0 ? ` (and ${plural(others.length, 'other way')} into this file)` : '';
  return ` Request data gets there from ${entry}${calls.length > 0 ? `: ${calls.join(' → ')}` : ''}${more}.`;
}

/** The same for calls reported whether or not request data reaches them: that it does, and in how many of them. */
export function saysWhich(reached: ReadonlyArray<{ chain?: string[] }>, all: number): string {
  if (reached.length === 0) return '';
  const how = saysHow(reached);
  if (all === 1) return how || ' Request data is in it.';
  return ` Request data is in ${reached.length === all ? 'all' : reached.length} of them.${how}`;
}
