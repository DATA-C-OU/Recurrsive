/**
 * What names hold as code runs: one statement after another, one way or
 * another through its branches, some rounds or none of a loop. A name given
 * a value holds that value and not what it held before, from there to the
 * end of the block; past the block, it holds what any of the ways there gave
 * it (`limit = int(limit)` in a `try`, `if x not in ALLOWED: x = "name"`).
 * What a check says of a value is known the same way: in the part that runs
 * when it held, and after the statement when no other part gets there.
 *
 * The walk of a file says where a statement's parts open and end; how each
 * language writes them is its own reader's (./ts-carried.ts,
 * ./python-carried.ts).
 */

import type { CarriedValue } from '@recurrsive/core';
import { together } from './carried-values.js';

type Values = readonly CarriedValue[];
type Way<K> = ReadonlyMap<K, Values>;

/** Where a part of a statement goes on to when what follows it does not run: out of the function, out of a loop or a `switch`, on to the next round, or nowhere in it (it throws, it ends the process). */
export type Leaves = 'returns' | 'breaks' | 'continues' | 'throws';

/** A statement being walked, one of whose parts runs. */
interface Fork<K> {
  /** What leaves a part of this statement goes to its end: a `break` out of a loop, a `return` out of a function. */
  readonly ends: ReadonlySet<Leaves>;
  /** What the names the part being walked has given a value held when it started; undefined between two parts. */
  before: Map<K, Values | undefined> | undefined;
  /** What the names each finished part gave a value held at its end, for the parts whose end the statement's end follows. */
  readonly ways: Array<Way<K>>;
  /** The same of the first part, whatever follows it: a handler starts where any of a `try` has run. */
  first?: Way<K>;
  /** The same of the last part, when its end is reached: one `case` runs into the next. */
  last?: Way<K> | undefined;
}

/** Where a part of a statement starts, when not only from what stands before the statement: past the whole of the first part (`else` of a `try`), past any of it (`except`), or past the part before as well (a `case` run into). */
export type After = 'first' | 'any of the first' | 'the one before';

const NOTHING_LEAVES: ReadonlySet<Leaves> = new Set();

/** What the walk of a language's statements tells: where they open, where their parts start and end, and where they close. */
export type Statements = Pick<Held<never>, 'opens' | 'part' | 'partEnds' | 'orNone' | 'closes'>;

export class Held<K> {
  private readonly now = new Map<K, Values>();
  private readonly first = new Map<K, Values>();
  private readonly forks: Array<Fork<K>> = [];
  /** No way leads to where the walk stands: every part of a statement before it left. */
  private unreached = false;

  /**
   * @param initially - What a name holds before the walk has given it anything: what a parameter is handed. Asked once for each name.
   * @param outlives - Whether a name first given a value inside a function is one that is there after it (a file's own variable). Where a language can say, a function that returns in many places does not carry each of its own variables out of each.
   */
  constructor(private readonly initially: (name: K) => Values, private readonly outlives: (name: K) => boolean = () => true) {}

  of(name: K): Values {
    return this.now.get(name) ?? this.atFirst(name);
  }

  private atFirst(name: K): Values {
    let values = this.first.get(name);
    if (values === undefined) {
      this.first.set(name, []); // one made of itself holds nothing more
      this.first.set(name, values = this.initially(name));
    }
    return values;
  }

  give(name: K, values: Values): void {
    for (let i = this.forks.length - 1; i >= 0; i--) {
      const { before } = this.forks[i]!;
      if (!before) continue;
      if (!before.has(name)) before.set(name, this.now.get(name));
      break;
    }
    this.now.set(name, values);
  }

  // ── Statements ───────────────────────────────────────────────────────────

  /** A statement opens, one of whose parts runs. What leaves a part by one of `ends` goes to the statement's end. */
  opens(ends = NOTHING_LEAVES): void {
    this.forks.push({ ends, before: undefined, ways: [] });
  }

  /** A part of the statement starts. */
  part(after?: After): void {
    const fork = this.forks[this.forks.length - 1]!;
    const from = after === 'the one before' ? fork.last : after && fork.first;
    fork.before = new Map();
    this.unreached = false;
    for (const [name, values] of from ?? []) this.give(name, after === 'first' ? values : together([this.of(name), values]));
    // What it runs on from does not end the statement
    if (from && after !== 'any of the first') fork.ways.splice(fork.ways.indexOf(from), fork.ways.includes(from) ? 1 : 0);
  }

  /** The part ends. */
  partEnds(leaves?: Leaves): void {
    const fork = this.forks[this.forks.length - 1]!;
    if (!fork.before) return;
    const way = this.given([fork]);
    fork.first ??= way;
    fork.last = !this.unreached && leaves === undefined ? way : undefined;
    if (!this.unreached) {
      if (leaves === undefined) fork.ways.push(way);
      else {
        let to = this.forks.length - 1;
        while (to >= 0 && !this.forks[to]!.ends.has(leaves)) to -= 1;
        if (to >= 0) this.forks[to]!.ways.push(this.given(this.forks.slice(to), leaves === 'returns' ? this.forks[to] : undefined));
      }
    }
    for (const [name, values] of fork.before) if (values === undefined) this.now.delete(name); else this.now.set(name, values);
    fork.before = undefined;
    this.unreached = false;
  }

  /** What every name given a value since these statements' parts started holds now: out of a function, those that are there after it. */
  private given(forks: ReadonlyArray<Fork<K>>, outOf?: Fork<K>): Way<K> {
    const way = new Map<K, Values>();
    const stays = (name: K): boolean => outOf?.before !== undefined && outOf.before.has(name) && outOf.before.get(name) === undefined && !this.outlives(name);
    for (const fork of forks) for (const name of fork.before?.keys() ?? []) if (!stays(name)) way.set(name, this.of(name));
    return way;
  }

  /** The statement ends: a name holds what any of the ways here gave it. */
  closes(): void {
    const { ways } = this.forks.pop()!;
    if (ways.length === 0) { this.unreached = true; return; }
    const [only] = ways;
    const names = ways.length === 1 ? only!.keys() : new Set(ways.flatMap((way) => [...way.keys()]));
    for (const name of names) {
      // Most ways left a name as another did: what they hold is one list
      const held = new Set(ways.map((way) => way.get(name) ?? this.of(name)));
      this.give(name, held.size === 1 ? [...held][0]! : together([...held]));
    }
  }

  /** The statement has another way to its end, on which none of its parts ran. `known` says what is known where none did. */
  orNone(known?: () => void): void {
    this.part();
    known?.();
    this.partEnds();
  }
}
