/**
 * @module @recurrsive/cli/options
 *
 * How an option that takes a number reads it. What is not a whole number
 * within its bounds is refused, naming the option and what it takes: read as
 * "no limit", as zero or as the default, it would answer another question
 * than the one asked.
 *
 * @packageDocumentation
 */

import { InvalidArgumentError } from 'commander';

/** The reader of an option that takes a whole number: at least `min` (default 1), at most `max` when there is one. */
export function wholeNumber({ min = 1, max }: { min?: number; max?: number } = {}): (value: string) => number {
  return (value) => {
    const n = /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    if (Number.isSafeInteger(n) && n >= min && n <= (max ?? Infinity)) return n;
    throw new InvalidArgumentError(`It takes a whole number${max === undefined ? ` of at least ${min}` : ` from ${min} to ${max}`}.`);
  };
}
