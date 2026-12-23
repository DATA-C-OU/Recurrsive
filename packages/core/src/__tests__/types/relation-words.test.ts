/**
 * Every type of relationship is said in words from both its ends, and no two
 * are said the same way: a list titled with them is one kind and no other.
 */

import { describe, it, expect } from 'vitest';
import { RelationTypeSchema, relationWords } from '../../index.js';

describe('relationWords', () => {
  it('names every type from its source and from its target', () => {
    expect(relationWords('imports', 'out')).toBe('Imports');
    expect(relationWords('imports', 'in')).toBe('Imported by');
    expect(relationWords('contains', 'in')).toBe('Contained in');
    for (const type of RelationTypeSchema.options) {
      for (const direction of ['out', 'in'] as const) expect(relationWords(type, direction), `${type} ${direction}`).toMatch(/^[A-Z][a-z-]+( [a-z]+)*$/);
    }
  });

  it('says no two kinds the same way, but for the one that is the same from both ends', () => {
    const said = RelationTypeSchema.options.flatMap((type) => [relationWords(type, 'out'), relationWords(type, 'in')]);
    expect(said.filter((words, i) => said.indexOf(words) !== i)).toEqual(['Conflicts with']);
  });
});
