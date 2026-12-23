/** What is left of a path once something on the way to it has been read. */

import { describe, expect, it } from 'vitest';
import { isItem, leftAfterReading } from '../utils/value-path.js';

describe('what reading an object gives of a value in it', () => {
  it('is the value itself when it is read at, or inside, its place', () => {
    expect(leftAfterReading('options.url', 'options.url')).toBe('');
    expect(leftAfterReading('options', 'options.url')).toBe('');
    expect(leftAfterReading(undefined, 'anything')).toBe('');
    expect(leftAfterReading(undefined, undefined)).toBe('');
  });

  it('is an object that still holds it, at the rest of the path, when what is read is around it', () => {
    expect(leftAfterReading('options.url', 'options')).toBe('url');
    expect(leftAfterReading('options.url', undefined)).toBe('options.url');
  });

  it('is nothing of it when what is read is elsewhere', () => {
    expect(leftAfterReading('options.url', 'options.base')).toBeUndefined();
    expect(leftAfterReading('options.url', 'url')).toBeUndefined();
  });

  it('tells the items of a list apart where their positions are known, and only there', () => {
    expect(leftAfterReading('2', '0')).toBeUndefined();
    expect(leftAfterReading('2', '2')).toBe('');
    expect(leftAfterReading('2.name', '[]')).toBe('name');
    expect(leftAfterReading('[].name', '0.name')).toBe('');
    expect(leftAfterReading('[]', 'length')).toBeUndefined();
    expect([isItem('[]'), isItem('12'), isItem('name'), isItem('')]).toEqual([true, true, false, false]);
  });
});
