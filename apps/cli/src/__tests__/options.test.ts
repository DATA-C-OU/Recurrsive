/**
 * Every option of the program that takes a number reads it the same way:
 * what is not a whole number within its bounds is refused, never read as the
 * default, as zero or as no limit.
 */

import { describe, it, expect } from 'vitest';
import type { Command, Option } from 'commander';
import { createProgram } from '../index.js';
import { wholeNumber } from '../options.js';

/** Every option of a command and of those below it, with the words that reach it. */
const optionsOf = (command: Command, path: string[] = []): Array<{ path: string; option: Option }> => [
  ...command.options.map((option) => ({ path: [...path, option.flags].join(' '), option })),
  ...command.commands.flatMap((c) => optionsOf(c, [...path, c.name()])),
];

describe('options that take a number', () => {
  it('reads a whole number within its bounds, and refuses anything else', () => {
    expect(wholeNumber()('12')).toBe(12);
    expect(wholeNumber({ min: 0 })('0')).toBe(0);
    expect(wholeNumber({ max: 1000 })('1000')).toBe(1000);
    for (const value of ['', 'x', '1.5', '-1', '0', '1e3', '99999999999999999999']) expect(() => wholeNumber()(value), value).toThrow('It takes a whole number of at least 1.');
    expect(() => wholeNumber({ max: 1000 })('1001')).toThrow('It takes a whole number from 1 to 1000.');
  });

  it('is how every such option of the program is read', () => {
    const numeric = optionsOf(createProgram()).filter(({ option }) => /<(?:n|number|seconds|minutes|hours|days|count)>/.test(option.flags));
    expect(numeric.length).toBeGreaterThanOrEqual(9);
    for (const { path, option } of numeric) {
      expect(option.parseArg, `${path} is read as text`).toBeDefined();
      expect(() => option.parseArg!('many', undefined), path).toThrow(/^It takes a whole number/);
      // A default is a number, as what is read is
      if (option.defaultValue !== undefined) expect(typeof option.defaultValue, path).toBe('number');
    }
  });
});
