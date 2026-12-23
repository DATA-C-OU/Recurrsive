/**
 * Where what a condition checks is known to hold: in the branch taken when
 * it does, and after a branch that leaves when it does not
 * (`if (!ALLOWED.includes(x)) return;`, `if x not in ALLOWED: raise`). Read
 * from where the check stands, through `not`, `and` and `or`, as the
 * languages evaluate them; how each writes a condition is its own reader's
 * (./ts-holds.ts, ./python-holds.ts).
 */

/** A stretch of a file, by position. */
export interface Stretch {
  from: number;
  to: number;
}

/** What a condition opens: what runs when it is true, what runs when it is false, and, when one of the two always leaves, what follows both. */
export interface Branches {
  whenTrue: Stretch;
  whenFalse?: Stretch | undefined;
  /** What follows, when it is only reached with the condition false (the first branch leaves), or only with it true. */
  after?: { stretch: Stretch; onlyWhen: boolean } | undefined;
}

/** How a language writes conditions. */
export interface ConditionSyntax<N> {
  /** The expression around one that says the same, or the opposite when `negated`. */
  around(node: N): { node: N; negated: boolean } | undefined;
  /** The two expressions joined by `and` or `or` one is part of; `right` is where the second stands, when the node is the first. */
  joined(node: N): { node: N; both: boolean; right?: Stretch } | undefined;
  /** What a condition opens; undefined when an expression is no condition. */
  opens(condition: N): Branches | undefined;
  /** From past an expression to the end of the function it stands in. */
  restOfFunction(node: N): Stretch;
}

/**
 * The stretches of a file in which a check is known to have held. One that
 * is no condition (kept in a variable, handed to an `assert`) is taken to
 * hold from there to the end of its function: what is made of it is not
 * followed.
 *
 * @param negated - The check is written as its opposite (`x not in ALLOWED`).
 */
export function whereHolds<N>(check: N, syntax: ConditionSyntax<N>, negated = false): Stretch[] {
  const within: Stretch[] = [];
  /** Whether the expression reached says that the check held, when it is true, and when it is false. */
  let whenTrue = !negated;
  let whenFalse = negated;
  let at = check;
  for (;;) {
    const same = syntax.around(at);
    const joined = same ? undefined : syntax.joined(at);
    if (same) {
      if (same.negated) [whenTrue, whenFalse] = [whenFalse, whenTrue];
      at = same.node;
    } else if (joined) {
      // What is on the right is read only when the left was true (`and`), or false (`or`)
      if (joined.right && (joined.both ? whenTrue : whenFalse)) within.push(joined.right);
      if (joined.both) whenFalse = false;
      else whenTrue = false;
      at = joined.node;
    } else break;
  }
  const branches = syntax.opens(at);
  if (!branches) return within.length > 0 || !(whenTrue || whenFalse) ? within : [syntax.restOfFunction(check)];
  if (whenTrue) within.push(branches.whenTrue);
  if (whenFalse && branches.whenFalse) within.push(branches.whenFalse);
  if (branches.after && (branches.after.onlyWhen ? whenTrue : whenFalse)) within.push(branches.after.stretch);
  return within;
}
