/**
 * A read that failed, taken for nothing there, and saved over: a file or a
 * store is read under a `catch` that answers with an empty list or record,
 * and what was made of the answer is written back to the same place. When the
 * read fails for any reason but absence (no permission, a connection reset, a
 * file cut short), everything that was there is replaced by what is new.
 *
 * Each language's reader says what a function does, in the terms below; which
 * of it is one read and one write of the same data is decided here, once:
 * within a function, through what an object keeps (`this.items`), and through
 * a function that reads and one that writes, called by a third.
 */

import type { FactLocation, SavedOverFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';

/** Where something is kept: a file by its path, a store by the object asked and the key. Each as the code writes it. */
export interface Place {
  kind: 'file' | 'store';
  /** The path, or the store's object. */
  at: string;
  /** Of a store: what names the record, in order. */
  key: readonly string[];
}

/** An expression, as far as it matters here: the names in it, and its text. */
export interface Said {
  names: readonly string[];
  text: string;
}

/** The names a function gives values to, and what each is given. */
export class Gives {
  /** A name → the names something made of it is given to. */
  private readonly uses = new Map<string, string[]>();
  private readonly given = new Map<string, Array<{ text: string; into: boolean }>>();
  /** What the object keeps under a name, by the text it was given. */
  private readonly keptAs = new Map<string, string>();

  /** `into`: put into what the name already holds (`x[k] = v`, `x.append(v)`), and not in its place. */
  add(name: string, { names, text }: Said, into = false): void {
    for (const from of names) addUnder(this.uses, from, name);
    addUnder(this.given, name, { text, into });
    if (isKept(name) && !into && !this.keptAs.has(text)) this.keptAs.set(text, name);
  }

  /** The names made of any of these, however many steps on, and these. */
  madeOf(names: Iterable<string>): Set<string> {
    const made = new Set(names);
    // A set gives what is added to it while it is walked
    for (const name of made) for (const next of this.uses.get(name) ?? []) made.add(next);
    return made;
  }

  /** An expression as it reads where nothing is named in between: a variable given once is what it was given. */
  told(text: string, params: readonly string[]): string {
    let at = text;
    for (let step = 0; step < 3 && !isKept(at) && !params.includes(at); step++) {
      const given = this.given.get(at);
      if (given?.length !== 1 || given[0]!.into) break;
      at = given[0]!.text;
    }
    return at;
  }

  /** What the object keeps this under, when it keeps it. */
  keeps(text: string): string {
    return this.keptAs.get(text) ?? text;
  }

  /** Whether what a name holds is changed, or replaced by something made of it. */
  addsTo(name: string): boolean {
    if ((this.given.get(name) ?? []).some((g) => g.into)) return true;
    for (const next of this.uses.get(name) ?? []) if (this.madeOf([next]).has(name)) return true;
    return false;
  }
}

/** A place of code in its file, in characters: what is written after what. */
type At = number;

/**
 * One function (or a file's top level), as far as reading, writing and
 * handing on goes. A name is a variable, `this.x` for what an object keeps,
 * or a call's answer ({@link answerOf}).
 */
export interface Unit {
  name: string;
  /** The class it is a method of. */
  owner?: string | undefined;
  params: readonly string[];
  gives: Gives;
  /** What the object keeps that it gives an empty value to. */
  empties: ReadonlySet<string>;
  /** Reads whose failure gives an empty value: to these names, to `unchanged` ones that are left as they were, or to whoever called. */
  reads: Array<{ place: Place; into: readonly string[]; unchanged: readonly string[]; returned: boolean; at: At; loc: FactLocation }>;
  /** Writes that replace what is there: the names the value is made of, and those that must hold something for it to run. */
  writes: Array<{ place: Place; from: readonly string[]; when: readonly string[]; at: At; loc: FactLocation }>;
  /** Calls of functions by a plain name, or of the object's own (`own`). `as`: the parameter an argument names. */
  calls: Array<{ to: string; own: boolean; args: ReadonlyArray<Said & { as?: string | undefined }>; answer: string; when: readonly string[]; at: At }>;
  /** The names in what it returns. */
  returns: readonly string[];
  /** Names it goes no further with when they are empty (`if not data: return`). */
  asked: ReadonlySet<string>;
}

/** The name a call's answer goes by, where nothing else names it: `save(merge(load()))`. */
export const answerOf = (at: At): string => `()${at}`;

/** What a class begins with, before any of its methods runs. */
export const beginning = (owner: string | undefined, names: readonly string[]): Unit => ({
  name: '', owner, params: [], gives: new Gives(), reads: [], writes: [], calls: [], returns: [], asked: new Set(), empties: new Set(names.map((name) => `this.${name}`)),
});

/** What is only a copy of something kept elsewhere, or of work that is done again: losing it costs making it again. */
const REMADE = /[cC]ache|CACHE|[cC]heckpoint|CHECKPOINT|(?:^|[^a-zA-Z])(?:tmp|temp|pid|lock|TMP|TEMP|PID|LOCK)(?:[^a-z]|$)|(?:Tmp|Temp|Pid|Lock)(?:[^a-z]|$)/;

/** More failed reads than this in one file is a file made to have them. */
const MOST_READS = 1_000;

/** A function that only passes on what another read is followed this many calls up. */
const MOST_PASSED_ON = 3;

/** A name every method of a class shares, as opposed to a function's own variable. */
const isKept = (name: string): boolean => name.startsWith('this.');

/** A place with each of its texts read by `as`. */
const placeAs = (place: Place, as: (text: string) => string): Place => ({ kind: place.kind, at: as(place.at), key: place.key.map(as) });

/** What a call hands over for a parameter, by its name or by its position. */
const handedFor = (unit: Unit, param: number, args: Unit['calls'][number]['args']): Unit['calls'][number]['args'][number] | undefined =>
  args.find((a) => a.as !== undefined && a.as === unit.params[param]) ?? (args[param]?.as === undefined ? args[param] : undefined);

/** A place named by what a function was handed, as the call that handed it names it. */
function asCalled(unit: Unit, place: Place, call: Unit['calls'][number], caller: Unit): Place {
  return placeAs(place, (text) => {
    const at = unit.params.indexOf(text);
    const handed = at >= 0 ? handedFor(unit, at, call.args) : undefined;
    return handed ? caller.gives.told(handed.text, caller.params) : text;
  });
}

/** Whether a text is a constant of the program: written out, or a name in capitals. */
const isConstant = (text: string): boolean => /^[a-zA-Z]{0,2}(['"`])[^'"`]*\1$/.test(text) || /^(\w+\.)*[A-Z][A-Z0-9_]*$/.test(text);

/** The same file; or the same store, and the same record or one of the same named table. */
function isSame(a: Place, b: Place): boolean {
  if (a.kind !== b.kind || a.at !== b.at) return false;
  const first = a.key[0];
  if (first === undefined) return a.kind === 'file';
  return first === b.key[0] && ((isConstant(first) && a.key.length > 1) || a.key.every((k, i) => k === b.key[i]));
}

const isRemade = (place: Place, names: ReadonlyArray<string | undefined> = []): boolean => [place.at, ...place.key, ...names].some((text) => text !== undefined && REMADE.test(text));

/** What was read, or an empty value in its place, held in one function under these names; from there it goes on to where it is written. */
interface Holding {
  read: Unit['reads'][number];
  readIn: Unit;
  /** Where it was read, as the function that holds it names the place. */
  place: Place;
  unit: Unit;
  names: readonly string[];
  /** Calls between the function that read it and this one. */
  passed: number;
}

class SavedOver {
  private readonly found = new Map<number, SavedOverFact>();
  private readonly named = new Map<string, Unit[]>();
  private readonly callers = new Map<string, Array<{ unit: Unit; call: Unit['calls'][number] }>>();
  private readonly methods = new Map<string, Unit[]>();

  constructor(private readonly units: readonly Unit[]) {
    for (const unit of units) {
      addUnder(this.named, this.idOf(unit.name, unit.owner), unit);
      if (unit.owner !== undefined) addUnder(this.methods, unit.owner, unit);
      for (const call of unit.calls) addUnder(this.callers, this.idOf(call.to, call.own ? unit.owner : undefined), { unit, call });
    }
  }

  run(): SavedOverFact[] {
    let followed = 0;
    for (const readIn of this.units) {
      for (const read of readIn.reads) {
        if (++followed > MOST_READS) return [...this.found.values()];
        const place = placeAs(read.place, (text) => readIn.gives.told(text, readIn.params));
        if (isRemade(read.place) || isRemade(place, [readIn.name, readIn.owner, ...read.into])) continue;
        const held = { read, readIn, place, unit: readIn, passed: 0 };
        // What an object keeps and a failed read leaves as it was is empty when its class began it so
        const names = [...read.into, ...read.unchanged.filter((name) => (this.methods.get(readIn.owner ?? '') ?? []).some((method) => method.empties.has(name)))];
        if (names.length > 0) this.follow({ ...held, names });
        if (read.returned) this.answered(held);
      }
    }
    return [...this.found.values()];
  }

  /** A function as its file's calls name it. */
  private idOf(name: string, owner: string | undefined): string {
    return `${owner ?? ''}.${name}`;
  }

  /** A function that answers with it: each call of the function holds the answer. */
  private answered({ read, readIn, place, unit, passed }: Omit<Holding, 'names'>): void {
    if (passed >= MOST_PASSED_ON) return;
    for (const { unit: caller, call } of this.callers.get(this.idOf(unit.name, unit.owner)) ?? []) {
      if (caller !== unit) this.follow({ read, readIn, place: asCalled(unit, place, call, caller), unit: caller, names: [call.answer], passed: passed + 1 });
    }
  }

  /** From names in a function: to a write there, to a function it is handed that writes, to whoever called; and, kept by the object, to the methods of its class. */
  private follow(held: Holding): void {
    const { unit } = held;
    const made = unit.gives.madeOf(held.names);
    if ([...made].some((n) => unit.asked.has(n))) return;
    this.within(held, made);
    if (held.passed > 0 && unit.returns.some((n) => made.has(n))) this.answered(held);
    if (unit.owner === undefined) return;
    const kept = [...made].filter((name) => isKept(name) && this.isAddedTo(name, held));
    if (kept.length === 0) return;
    // The place in the words the other methods have for it: what this one keeps on the object under a name is that name
    const place = placeAs(held.place, (text) => unit.gives.keeps(text));
    for (const method of this.methods.get(unit.owner) ?? []) {
      if (method === unit) continue;
      const there = method.gives.madeOf(kept);
      if (![...there].some((n) => method.asked.has(n))) this.within({ ...held, unit: method, place }, there);
    }
  }

  /** Whether a method of the class changes what the object keeps, or gives it a value made of it: one only ever replaced whole is not lost with what was read. */
  private isAddedTo(name: string, { unit, readIn }: Holding): boolean {
    return (this.methods.get(unit.owner!) ?? []).some((method) => method !== unit && method !== readIn && method.gives.addsTo(name));
  }

  private within({ read, readIn, place, unit }: Holding, made: ReadonlySet<string>): void {
    for (const write of unit.writes) {
      if (unit === readIn && write.at < read.at) continue;
      if (write.from.some((n) => made.has(n)) && !write.when.some((n) => made.has(n)) && isSame(place, placeAs(write.place, (text) => unit.gives.told(text, unit.params)))) this.pair(read, readIn, write, unit);
    }
    for (const call of unit.calls) {
      if (call.when.some((n) => made.has(n)) || !call.args.some((a) => a.names.some((n) => made.has(n)))) continue;
      for (const writer of this.named.get(this.idOf(call.to, call.own ? unit.owner : undefined)) ?? []) {
        const handed = writer.params.filter((_, at) => handedFor(writer, at, call.args)?.names.some((n) => made.has(n)));
        const inside = writer.gives.madeOf(handed);
        if ([...inside].some((n) => writer.asked.has(n))) continue;
        for (const write of writer.writes) {
          if (!write.from.some((n) => inside.has(n)) || write.when.some((n) => inside.has(n))) continue;
          if (isSame(place, asCalled(writer, placeAs(write.place, (text) => writer.gives.told(text, writer.params)), call, unit))) this.pair(read, readIn, write, writer);
        }
      }
    }
  }

  /** One read is one finding, with the first write that saves over what it was to read. */
  private pair(read: Holding['read'], readIn: Unit, write: Unit['writes'][number], writeIn: Unit): void {
    if (this.found.has(read.at) || isRemade(write.place, [writeIn.name])) return;
    const named = (unit: Unit): string | undefined => (unit.name === '' ? undefined : unit.owner === undefined ? unit.name : `${unit.owner}.${unit.name}`);
    const [reads, writes] = [named(readIn), named(writeIn)];
    this.found.set(read.at, {
      kind: read.place.kind, place: [read.place.at, ...read.place.key].join(', ').slice(0, 120),
      read: read.loc, write: write.loc, ...(reads ? { readIn: reads } : {}), ...(writes ? { writeIn: writes } : {}),
    });
  }
}

/** The reads of a file whose failure is saved over, from what each of its functions does. */
export function savedOver(units: readonly Unit[]): SavedOverFact[] {
  if (!units.some((u) => u.reads.length > 0) || !units.some((u) => u.writes.length > 0)) return [];
  return new SavedOver(units).run();
}

/** What tells an absence from a failure, keeps the old data aside, gives up, or says that what is read can be made again: a handler that says any of it does not lose what was there. */
export const TELLS_APART = /cache|ENOENT|\berrno\b|\.code\b|\bisNotFound|not_?found|NoSuchKey|\b(copy|copyfile|copyFile|copyFileSync|copy2|move|rename|renameSync|replace)\s*\(|\.bak\b|backup|corrupt|quarantine|\bexit\s*\(/i;

const BEGINS_WITH = /^(\w+\.)*_*(default|empty|initial|blank|fresh|new)[A-Z_]?\w*$|(^|\.)\w*(DEFAULTS?|EMPTY|INITIAL)(_\w+)?$|(Defaults?|Empty)$/;
/** Whether a name says it is what a program begins with when it has nothing yet: `DEFAULT_STATE`, `emptyConfig`. */
export const isBeginning = (name: string): boolean => name.length <= LONGEST_NAME && BEGINS_WITH.test(name);
/** No name is longer than this, and the pattern need not be read against a text that is. */
const LONGEST_NAME = 200;
