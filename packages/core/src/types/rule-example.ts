/**
 * A rule shown: what it finds and what it advises, as a change to a small
 * project. The one shape the server answers with and every surface draws.
 */

/**
 * What a rule finds, and the same project done as it advises: checked by the
 * rule itself (evaluation/examples, scripts/examples.mjs), so what a person
 * is shown is what the product does.
 */
export interface RuleExample {
  /** What it is written in, as a person says it: `TypeScript`, `Dockerfile`. */
  language: string;
  /** Each file, whole, as the change is from what the rule finds to what it advises: a line of a diff each (`-` as found, `+` as advised, a space for what stays). */
  files: Array<{ file: string; change: string }>;
  /** What the git history says, for a rule that reads it: who, how many commits, of what. */
  history?: string;
  /** What the history says once it is settled, where that takes time. */
  later?: string;
}

/** One line of an example's change: what becomes of it, and its text. */
export interface ChangedLine {
  is: 'kept' | 'removed' | 'added';
  text: string;
}

const BECOMES: Readonly<Record<string, ChangedLine['is']>> = { '-': 'removed', '+': 'added' };

/** A change's lines, apart from the signs that say what becomes of each. */
export const changedLines = (change: string): ChangedLine[] =>
  change.split('\n').map((line) => ({ is: BECOMES[line.slice(0, 1)] ?? 'kept', text: line.slice(1) }));
