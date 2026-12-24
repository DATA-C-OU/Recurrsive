/**
 * What a condition says when it is true, and when it is false, read from the
 * condition down through `not`, `and` and `or` as the languages evaluate
 * them (`if not (sort in SORTS and order in ORDERS): raise`). How each
 * language writes a condition, and which checks it knows, is its own
 * reader's (./ts-carried.ts, ./python-carried.ts).
 */

import type { ArgumentPlace } from '@recurrsive/core';
import type { Limit } from './carried-values.js';

/** What a check says of a value: an expression, and what is known of what it gives, or of each of the items it gives. */
export interface Check<N> {
  value: N;
  limit: Limit;
  items?: true;
  /** The check is written as its opposite (`x not in ALLOWED`). */
  negated?: boolean;
  /** A function of the project says it (`if err := validName(name); err != nil`): what the value may be then is for whoever reads that function to say, and `limit` says nothing. */
  by?: { to: string; at: ArgumentPlace };
}

/** What is known as code runs, for whoever walks its statements. */
export interface Known<N> {
  /** What a condition says where it was true, or false. */
  when(condition: N, is: boolean): ReadonlyArray<Check<N>>;
  /** What checks say holds from here on. */
  know(checks: ReadonlyArray<Check<N>>): void;
  /** A round of a loop starts; and the loop is over, having gone through all it was given. */
  roundStarts(loop: N): void;
  roundEnds(loop: N): (() => void) | undefined;
}

/** How a language writes conditions. */
export interface Conditions<N> {
  /** The condition one says the same as, or the opposite of when `negated`: what is in its brackets, after its `not`, or kept under the name it is. */
  within(condition: N): { node: N; negated: boolean } | undefined;
  /** The two conditions one joins: with `and` (`both`), or with `or`. */
  joined(condition: N): { left: N; right: N; both: boolean } | undefined;
  /** What a check says, when it is one. */
  said(condition: N): ReadonlyArray<Check<N>>;
  text(node: N): string;
}

const NOTHING: readonly never[] = [];

/** Functions that do not come back when a condition handed to them does not hold, by their name: `assert.ok(…)`, `invariant(…)`, `ensure(…)`. */
export const ASSERTS = /(^|[._])(assert|ensure|check|require|verify|validate|must|expect|invariant|demand|precondition|guard)/i;

/** What conditions say, each asked once. */
export class Said<N extends object> {
  private readonly known = { true: new Map<N, ReadonlyArray<Check<N>>>(), false: new Map<N, ReadonlyArray<Check<N>>>() };

  constructor(private readonly conditions: Conditions<N>) {}

  /** What is known of the values a condition checks where it was true, or where it was false. */
  when(condition: N, is: boolean): ReadonlyArray<Check<N>> {
    const known = this.known[is ? 'true' : 'false'];
    let said = known.get(condition);
    if (!said) {
      known.set(condition, NOTHING); // a condition kept under a name and made of itself says nothing
      known.set(condition, said = this.read(condition, is));
    }
    return said;
  }

  private read(condition: N, is: boolean): ReadonlyArray<Check<N>> {
    const inner = this.conditions.within(condition);
    if (inner) return this.when(inner.node, inner.negated ? !is : is);
    const joined = this.conditions.joined(condition);
    if (joined) {
      const left = this.when(joined.left, is);
      const right = this.when(joined.right, is);
      if (joined.both === is) return left.length === 0 ? right : right.length === 0 ? left : [...left, ...right];
      // Either may be why: known is what both say
      return left.length === 0 || right.length === 0 ? NOTHING : left.filter((a) => right.some((b) => this.same(a, b)));
    }
    const said = this.conditions.said(condition);
    return said.length === 0 ? said : said.filter((c) => !c.negated === is);
  }

  private same(a: Check<N>, b: Check<N>): boolean {
    return a.limit === b.limit && a.items === b.items && a.by?.to === b.by?.to && a.by?.at === b.by?.at && this.conditions.text(a.value) === this.conditions.text(b.value);
  }
}
