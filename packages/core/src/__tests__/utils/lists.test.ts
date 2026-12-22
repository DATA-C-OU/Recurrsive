import { describe, expect, it } from 'vitest';
import { addUnder, appendAll, largest } from '../../utils/lists.js';

describe('a list as long as a repository makes it', () => {
  // more items than a call takes as arguments: `into.push(...many)` and `Math.max(...many)` end with a RangeError
  const many = Array.from({ length: 300_000 }, (_, i) => i);

  it('is added to another whatever its length', () => {
    const into: number[] = [-1];
    appendAll(into, many);
    expect(into).toHaveLength(300_001);
    expect(into.at(-1)).toBe(299_999);
    appendAll(into, new Set([7, 8]));
    expect(into.slice(-2)).toEqual([7, 8]);
  });

  it('is measured whatever its length, and says what it is told when it is empty', () => {
    expect(largest(many)).toBe(299_999);
    expect(largest(many, 1_000_000)).toBe(1_000_000);
    expect(largest([], -1)).toBe(-1);
    // what Math.max says of nothing
    expect(largest([])).toBe(-Infinity);
  });

  it('grows under a key of a map by the item added, not by a copy of itself', () => {
    const byKey = new Map<string, number[]>();
    addUnder(byKey, 'a', 1);
    const held = byKey.get('a');
    addUnder(byKey, 'a', 2);
    addUnder(byKey, 'b', 3);
    expect([...byKey]).toEqual([['a', [1, 2]], ['b', [3]]]);
    // the list the map held is the one that grew
    expect(byKey.get('a')).toBe(held);
    // rebuilt for every item, these 300,000 under one key would copy 45 billion of them
    for (const n of many) addUnder(byKey, 'many', n);
    expect(byKey.get('many')).toHaveLength(300_000);
  });
});
