/**
 * @module @recurrsive/core/utils/complexity
 *
 * When a function is too complex to change safely: one definition, for the
 * rule that reports such functions and for the extractor, which keeps a
 * function that has no name only when a rule has something to say of it.
 */

/**
 * Cognitive complexity from which a function is too complex to change safely.
 * SonarSource suggests refactoring from 15; this claims more (a change there
 * is a risk), so it starts at 25: on the repositories measured, 15 flagged
 * one function in twenty of a large codebase, 25 one in fifty, and every
 * function labelled a true positive scored 32 or more.
 */
export const COMPLEX = 25;
/** A function this long no longer fits on a screen, and is no longer read whole. */
export const SCREEN_LINES = 40;
/** Complexity past which even a short function is too nested to follow. */
export const COMPLEX_AT_ANY_LENGTH = 50;

/** A function hard to follow and too long to read whole, or too nested at any length. */
export function isComplexFunction(s: { kind: string; complexity: number; lineCount: number }): boolean {
  return (s.kind === 'function' || s.kind === 'method')
    // A function that fits on a screen is read whole: a flat list of tests there is easy, however long the list
    && ((s.complexity >= COMPLEX && s.lineCount > SCREEN_LINES) || s.complexity >= COMPLEX_AT_ANY_LENGTH);
}
