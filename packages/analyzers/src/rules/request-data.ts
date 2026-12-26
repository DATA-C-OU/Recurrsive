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

import { addUnder, holdsTypes, isItem, leftAfterReading, plural, routeName, stepAt } from '@recurrsive/core';
import type { ArgumentPlace, CarriedValue, DangerousCallFact, EndpointFact, FactLocation, HandedOnFact, OutboundCallFact, ProjectFacts, Severity, WayStep } from '@recurrsive/core';
import { ClassFields } from './class-fields.js';
import type { OfClass } from './class-fields.js';
import type { FactIndex } from './framework.js';
import type { GraphNode } from './call-graph.js';

type CallThrough = NonNullable<CarriedValue['through']>[number];

/** What is asked of a value where it arrives: that it is in the text, or that it decides a URL's host. */
type Question = 'text' | 'host';

/** What is known of request data as an object: the class a framework made it of, and the paths at which it holds nothing someone chose freely (it was checked there, or written over). */
interface Shape {
  type?: OfClass | undefined;
  except?: readonly string[] | undefined;
}

/** Request data in a parameter of a function (or at one path of what it is handed there), and how it got in. */
interface Arrived extends Shape {
  node: GraphNode;
  at: number;
  property?: string;
  /** On the way it was written into SQL, which is where the query is reported. */
  built: boolean;
  /** What the request's data was read in: a route, or a function. */
  entry: WayStep;
  /** The call that handed it in; none for a parameter the framework fills from the request. */
  via?: { from?: Arrived; call: WayStep };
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

/** What is read of a value found at a path, when what is read is the value or a part of it: `sort` of `body.sort`, for one at `body`. */
const partRead = (at: string | undefined, read: string | undefined): string | undefined => read?.split('.').slice(at?.split('.').length ?? 0).join('.') || undefined;

/** The path one is inside another, or undefined when it is not: `size` for `page.size` in `page`; empty for the same path. */
const pathIn = (path: string, outer: string): string | undefined => (path === outer ? '' : path.startsWith(`${outer}.`) ? path.slice(outer.length + 1) : undefined);

/** Functions that take apart what they are handed: a part of what they give is a part of that. */
const PARSES = /(^|[._])(parse|load|decode|deserial|unpack|unmarshal|from_?json|to_?(dict|object)|validate|normali[sz]e|clean|convert|extract|split|match|exec|search)\w*$/i;

/** Functions that are there to check what they are handed, by their name: `validate_client_id`, `assertAllowed`, `isPublic`. */
const CHECKS = /(^|\.)_*(assert|check|ensure|is|can|must|validate|verify|require|refuse|reject|restrict|forbid|guard|prevent|deny)(_|[A-Z]|$)[^.]*$/;

/**
 * Whether what came through a call is a check's word: what a function found
 * its argument to be when it said yes (`?0`; Go's `if err := valid(name);
 * err != nil`). One that is not seen to find anything leaves the value what
 * it was.
 */
const isCheck = (c: CallThrough): boolean => c.gives?.startsWith('?') === true;

/** Whether a name is a class's. */
const namesClass = (to: string): boolean => /(^|\.)_*[A-Z]\w*[a-z]\w*$/.test(to);

/** How a call was written, in a chain a person reads: `runSearch()`, `this.store.find()`. */
export const asCall = (to: string): string => `${to.replace(/^\./, '…')}()`;

/** A call as a step of the way to a place. What a method calls its own object is `this` in the graph, whatever the language: Python's has a name of its own choosing, so there the method's stands alone. */
export const callStep = (to: string, at: FactLocation): WayStep => stepAt(asCall(at.file.endsWith('.py') ? to.replace(/^this\./, '') : to), at);

/** The last name of a function as the graph names it; undefined when it has none of its own. */
function nameOf(from: string): string | undefined {
  const last = from.split('.').pop()!;
  return last.startsWith('<') ? undefined : last;
}

/** Which of the values of its function one is: a parameter, with the path read of it; empty for what was read of the request. */
const nameOfValue = (v: CarriedValue): string => (v.parameter ? [v.parameter.at, v.parameter.property].filter((p) => p !== undefined).join(' ') : '');

/** Whether what is known of one is no more than what is known of the other: where it goes, the other goes too. */
function saysNoMore(a: Shape, b: Shape): boolean {
  return (a.type === undefined || (a.type.cls === b.type?.cls && a.type.list === b.type.list)) && (a.except ?? []).every((p) => b.except?.includes(p));
}

function reached<T extends object>(call: T, here: boolean, elsewhere: () => WayStep[] | undefined): Array<Reached<T>> {
  if (here) return [{ ...call }];
  const way = elsewhere();
  return way ? [{ ...call, way }] : [];
}

export class RequestData {
  private readonly arrivals = new Map<Question, Map<string, Arrived[]>>();
  /** What each function hands on, by the parameter it was handed itself. */
  private handedFrom: Map<string, Array<{ call: HandedOnFact; value: CarriedValue }>> | undefined;
  private routes: Map<GraphNode, EndpointFact> | undefined;

  private readonly classes: ClassFields;

  constructor(private readonly facts: ProjectFacts, private readonly ix: FactIndex) {
    this.classes = new ClassFields(ix, (method) => this.functionSays(method, { to: method, at: 0 }, 'text', MOST_GIVEN) === 'keeps');
  }

  /** The calls whose text holds request data: read in the function that makes the call, or handed to it from where it is read. */
  reachesText(calls: readonly DangerousCallFact[]): Array<Reached<DangerousCallFact>> {
    return calls.flatMap((d) => reached(d, this.inText(d), () => this.chainToText(d)));
  }

  /**
   * Every one of the calls, each with whether its text holds request data and how that gets there: for what is
   * reported either way and is as severe as `where` when it does.
   */
  marked(calls: readonly DangerousCallFact[], where: Severity): Array<Marked<DangerousCallFact>> {
    return calls.map((d) => {
      const [it] = this.reachesText([d]);
      return it ? { ...it, reached: true, severity: where } : { ...d, reached: false };
    });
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
   * that returns text of its own (placeholders, a column of its own table),
   * or gives back only what it found allowed, keeps the input out of it. A
   * function that is not the project's, or that writes what it was handed
   * into what it returns, does not.
   */
  private inText(d: DangerousCallFact): boolean {
    if (!d.inputDerived || !d.carries) return d.inputDerived;
    return this.own(d.carries, d.loc.file, d.runsIn, 'text');
  }

  /** Whether request input read in the function itself decides the host an outbound call goes to. */
  private decidesHost(o: OutboundCallFact): boolean {
    if (!o.targetFromInput || !o.targetCarries) return o.targetFromInput === true;
    return this.own(o.targetCarries.filter((v) => !this.isGuarded(o.loc.file, o.runsIn, v)), o.loc.file, o.runsIn, 'host');
  }

  private own(values: readonly CarriedValue[], file: string, from = '', question: Question): boolean {
    return values.some((v) => !v.parameter && !this.isNumber(v, file) && !(question === 'text' && v.shaped) && !(v.through ?? []).some((c) => this.keepsOut(c, file, from, question))
      // Of the request itself handed to a function, only what that is seen to give of it
      && !(v.request && !(v.through ?? []).every((c) => this.says(c, file, from, question) === 'gives')));
  }

  /** Whether a value was read into a field that is never text: a number, a flag, a moment. */
  private isNumber({ readInto }: CarriedValue, file: string): boolean {
    const of = readInto?.property === undefined ? undefined : this.classes.declared(file, readInto.type);
    return of !== undefined && this.classes.at(of, readInto!.property!) === 'plain';
  }

  /**
   * Whether input read in the function itself is not in what a call gave
   * back. Where nobody can say what a call does, a text it was handed counts
   * as being in the text it gives. Not in what a method of an object makes
   * of the object, nor in one part of what is given for a key (`url` of the
   * row found by an id), and as the host of an address only when the address
   * was the first thing handed over (`normalized(url)`, not
   * `url_for("file", name=…)`).
   */
  private keepsOut(c: CallThrough, file: string, from: string, question: Question): boolean {
    const says = this.says(c, file, from, question);
    if (says !== 'unknown') return says === 'keeps';
    if (c.at === 'self') return !namesClass(c.to);
    if (this.ix.callGraph.resolve(file, from, c.to).length > 0) return false;
    return (c.gives !== undefined && !PARSES.test(c.to)) || (question === 'host' && c.at !== 0);
  }

  /** How request data read elsewhere gets into the text of a call, step by step; undefined when it is not seen to. */
  private chainToText(d: DangerousCallFact): WayStep[] | undefined {
    return this.chainTo(d.carries, d.loc.file, d.runsIn, 'text', d.kind !== 'sql_handed');
  }

  /** The same, for the host of an outbound call; a function on the way that checks a URL's host ends it. */
  private chainToHost(o: OutboundCallFact): WayStep[] | undefined {
    return this.chainTo(o.targetCarries, o.loc.file, o.runsIn, 'host');
  }

  private chainTo(values: readonly CarriedValue[] | undefined, file: string, from: string | undefined, question: Question, built = true): WayStep[] | undefined {
    for (const v of values ?? []) {
      if (!v.parameter || !this.givenBack(v, file, from ?? '', question) || (question === 'host' && this.isGuarded(file, from, v))) continue;
      for (const arrived of this.arrivedIn(question).get(place(`${file}#${v.parameter.of}`, v.parameter.at)) ?? []) {
        if (leftAfterReading(arrived.property, v.parameter.property) !== '' || !this.partOf(arrived, partRead(arrived.property, v.parameter.property)) || (arrived.built && !built)) continue;
        const way: WayStep[] = [];
        for (let a: Arrived | undefined = arrived; a; a = a.via?.from) {
          if (a.via) way.unshift(a.via.call);
          if (!a.via?.from) way.unshift(a.entry);
        }
        return way;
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
      if (there.some((b) => (b.property === undefined || b.property === a.property) && b.built === a.built && saysNoMore(b, a))) return;
      addUnder(arrivals, place(a.node, a.at), a);
      queue.push(a);
    };
    this.readInHandlers(arrive);
    for (const call of this.facts.handedOn) {
      if (!this.followed(call, question)) continue;
      for (const v of call.carries) {
        if (v.parameter || this.isNumber(v, call.loc.file) || !this.answers(call) || !this.passes(v, call, question)) continue;
        this.handIn(call, v.under, { entry: this.entryOf(call) }, arrive, { except: v.except });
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
      for (const node of graph.resolve(e.loc.file, '', e.handler)) for (const at of e.inputParameters) this.fill(node, at, stepAt(routeName(e), e.loc), arrive);
    }
    for (const hook of this.facts.requestHooks) {
      if (!hook.handler || !(hook.filled || hook.inputParameters)) continue;
      for (const node of graph.resolve(hook.loc.file, '', hook.handler)) {
        const parameters = this.ix.symbol(node)?.parameters ?? [];
        const inputs = hook.inputParameters ?? parameters.flatMap((p, at) => (p.plain ? [] : [at]));
        const name = nameOf(node.slice(node.indexOf('#') + 1));
        for (const at of inputs) this.fill(node, at, stepAt(hook.filled && name !== undefined ? `${name}(), which requests run first` : hook.hook, hook.loc), arrive);
      }
    }
  }

  /** One parameter filled from the request, held to its type ({@link ClassFields.named}). */
  private fill(node: GraphNode, at: number, entry: WayStep, arrive: (a: Arrived) => void): void {
    const file = node.slice(0, node.indexOf('#'));
    const type = holdsTypes(this.ix.files.get(file)?.language) ? this.heldTo(node, at, undefined) : this.classes.named(file, this.ix.symbol(node)?.parameters?.[at] ?? {});
    if (type !== 'plain') arrive({ node, at, built: false, entry, ...(type ? { type } : {}) });
  }

  /** What is known of a part of request data, or undefined when nothing in it is what someone chose freely. */
  private partOf(whole: Shape, path: string | undefined): Shape | undefined {
    if (path === undefined) return whole;
    const except: string[] = [];
    for (const out of whole.except ?? []) {
      if (pathIn(path, out) !== undefined) return undefined;
      const left = pathIn(out, path);
      if (left) except.push(left);
    }
    const type = whole.type && this.classes.at(whole.type, path);
    return type === 'plain' ? undefined : { type, ...(except.length > 0 ? { except } : {}) };
  }

  /** Request data in a parameter goes on into every call that hands it further. */
  private handOn(arrived: Arrived, question: Question, arrive: (a: Arrived) => void): void {
    this.handedFrom ??= this.byParameter();
    for (const { call, value } of this.handedFrom.get(place(arrived.node, arrived.at)) ?? []) {
      if (!this.followed(call, question) || !this.passes(value, call, question)) continue;
      const read = value.parameter!.property;
      const left = leftAfterReading(arrived.property, read);
      if (left === undefined) continue;
      // An object is handed on with the data somewhere in it: only as it came, and still at that place
      if (left !== '' && (!value.itself || value.through || value.except?.includes(first(left)))) continue;
      const known = left === '' ? this.partOf(arrived, partRead(arrived.property, read)) : arrived;
      if (!known) continue;
      const as = value.itself && !value.through ? { type: known.type, except: left === '' ? [...(known.except ?? []), ...(value.except ?? [])] : known.except } : {};
      this.handIn(call, [value.under, left].filter(Boolean).join('.') || undefined, { from: arrived }, arrive, as);
    }
  }

  private handIn(call: HandedOnFact, property: string | undefined, came: { from: Arrived } | { entry: WayStep }, arrive: (a: Arrived) => void, known: Shape): void {
    if (property !== undefined && property.split('.').length > MOST_NAMES) return;
    const from = 'from' in came ? came.from : undefined;
    for (const node of this.ix.callGraph.resolve(call.loc.file, call.from, call.to, call.kind)) {
      const at = this.position(node, call.at);
      const type = known.type ?? (at === undefined ? undefined : this.heldTo(node, at, property));
      if (at === undefined || type === 'plain') continue;
      arrive({
        node, at, ...(property !== undefined ? { property } : {}), ...(type ? { type } : {}), ...(known.except?.length ? { except: known.except } : {}),
        built: call.sql !== undefined || from?.built === true, entry: 'entry' in came ? came.entry : came.from.entry, via: { ...(from ? { from } : {}), call: callStep(call.to, call.loc) },
      });
    }
  }

  /** What a parameter's type says of what is handed there, or of a part of it, where the program is held to its types (Go). */
  private heldTo(node: GraphNode, at: number, property: string | undefined): OfClass | 'plain' | undefined {
    const file = node.slice(0, node.indexOf('#'));
    const parameter = holdsTypes(this.ix.files.get(file)?.language) ? this.ix.symbol(node)?.parameters?.[at] : undefined;
    if (parameter?.plain) return 'plain';
    const of = parameter?.type === undefined ? undefined : this.classes.declared(file, parameter.type, parameter.list);
    return of && property !== undefined ? this.classes.at(of, property) : of;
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
    return this.givenBack(v, call.loc.file, call.from, question) && !(question === 'host' && this.isGuarded(call.loc.file, call.from, v));
  }

  /** What each function hands to one that is there to check where an address goes, by function: its parameters (and a path of one), or, as an empty name, what it read of the request. */
  private guarded: Map<GraphNode, Set<string>> | undefined;

  /** Whether a function has a value checked by another: `validate(url)`, whatever file that is written in. */
  private isGuarded(file: string, from: string | undefined, v: CarriedValue): boolean {
    this.guarded ??= this.readGuarded();
    const checked = this.guarded.get(`${file}#${from ?? ''}`);
    return checked !== undefined && (checked.has(nameOfValue(v)) || (v.parameter?.property !== undefined && checked.has(String(v.parameter.at))));
  }

  private readGuarded(): Map<GraphNode, Set<string>> {
    const guarded = new Map<GraphNode, Set<string>>();
    if (!this.facts.symbols.some((s) => s.guardsUrl)) return guarded;
    for (const call of this.facts.handedOn) {
      // One that checks the address it goes to itself says nothing of where its caller goes
      if (!CHECKS.test(call.to) || !this.ix.callGraph.resolve(call.loc.file, call.from, call.to, call.kind).some((node) => this.ix.symbol(node)?.guardsUrl)) continue;
      const from = `${call.loc.file}#${call.from}`;
      const checked = guarded.get(from) ?? new Set();
      for (const v of call.carries) checked.add(nameOfValue(v));
      guarded.set(from, checked);
    }
    return guarded;
  }

  /** Where the request's data is read, in words: the route its function answers, or the function. */
  private entryOf(call: HandedOnFact): WayStep {
    const node = `${call.loc.file}#${call.from}`;
    const route = this.routeOf().get(node);
    if (route) return stepAt(routeName(route), route.loc);
    const name = nameOf(call.from);
    return stepAt(name !== undefined ? `${name}() in ${call.loc.file}` : `${call.loc.file}:${call.loc.line}`, (name !== undefined && this.ix.symbol(node)?.loc) || call.loc);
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
    if (reached.length === 0) return isCheck(c) ? 'gives' : 'unknown';
    const each = reached.map((node): Says => {
      const key = `${node}\0${c.at}\0${c.property ?? ''}\0${c.gives ?? ''}\0${question}\0${deep}`;
      let said = this.said.get(key);
      if (said === undefined) this.said.set(key, said = this.functionSays(node, c, question, deep));
      return said;
    });
    return each.includes('gives') ? 'gives' : each.every((s) => s === 'keeps') ? 'keeps' : isCheck(c) ? 'gives' : 'unknown';
  }

  private functionSays(node: GraphNode, c: CallThrough, question: Question, deep: number): Says {
    const fn = this.ix.symbol(node);
    // An object made of the value by its class: `Page.model_validate(body).limit`
    if (fn?.kind === 'class' && c.at === 'self') return c.gives !== undefined && this.classes.at({ cls: node }, c.gives) === 'plain' ? 'keeps' : 'gives';
    if (c.at === 'self' && fn?.readsSelf) return 'unknown';
    if (fn?.ownText?.includes('') || (c.gives !== undefined && fn?.ownText?.includes(first(c.gives)))) return 'keeps';
    if (!fn?.givesBack || deep === 0) return 'unknown';
    const own = node.slice(node.indexOf('#') + 1);
    const at = this.position(node, c.at);
    // Seen to answer with something it was handed, and never with this: the row of a list a key names is not the key
    if (at !== undefined && fn.givesBack.some((v) => v.parameter) && !fn.givesBack.some((v) => v.parameter?.at === at)) return 'keeps';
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
    // Seen in what it returns, and never as it can do harm there: found allowed first, or, for a host, a path after the project's own address
    return back.every((v) => (question === 'text' ? v.shaped : !v.leads)) ? 'keeps' : 'unknown';
  }
}

/** Something request data is found to reach, with how it gets there when it was read in another function. */
export type Reached<T> = T & { way?: WayStep[] };

/** The same for something reported whether or not request data reaches it. */
export type Marked<T> = Reached<T> & { reached: boolean; severity?: Severity };

/** How the request's data gets there, as a sentence of a finding: the first way found, and how many more there are. */
export function saysHow(reached: ReadonlyArray<{ way?: WayStep[] }>): string {
  const [way, ...others] = reached.flatMap((r) => (r.way ? [r.way.map((step) => step.says)] : []));
  if (!way) return '';
  const [entry, ...calls] = way;
  const more = others.length > 0 ? ` (and ${plural(others.length, 'other way')} into this file)` : '';
  return ` Request data gets there from ${entry}${calls.length > 0 ? `: ${calls.join(' → ')}` : ''}${more}.`;
}

/** The same for calls reported whether or not request data reaches them: that it does, and in how many of them. */
export function saysWhich(calls: ReadonlyArray<{ reached: boolean; way?: WayStep[] }>): string {
  const reached = calls.filter((c) => c.reached);
  if (reached.length === 0) return '';
  const how = saysHow(reached);
  if (calls.length === 1) return how || ' Request data is in it.';
  return ` Request data is in ${reached.length === calls.length ? 'all' : reached.length} of them.${how}`;
}
