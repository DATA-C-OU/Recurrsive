import { describe, it, expect } from 'vitest';
import { OpportunityCategorySchema } from '@recurrsive/core';
import { CATEGORY_DIMENSION, healthIndex, scoreFindings } from '../health.js';

const f = (severity: string, category = 'security') => ({ severity, category }) as never;

describe('health index', () => {
  it('is 100 with no findings and falls with severity points', () => {
    expect(scoreFindings([]).overall).toBe(100);
    expect(scoreFindings([f('critical')]).overall).toBe(95); // 100·e^(−10/200)
    expect(scoreFindings(Array.from({ length: 20 }, () => f('high'))).overall).toBe(61); // 100 points
    expect(scoreFindings([f('info')]).overall).toBe(100);
  });

  it('maps every rule category to a dimension', () => {
    for (const category of OpportunityCategorySchema.options) expect(CATEGORY_DIMENSION[category], category).toBeDefined();
  });

  it('scores each dimension from its finding count, with its level', () => {
    const index = healthIndex([f('low', 'ux'), f('low', 'accessibility'), f('medium', 'privacy')]);
    expect(index.dimensions.find((d) => d.dimension === 'product')).toEqual({ dimension: 'product', score: 82, level: 'optimizing', findings: 2 });
    expect(index.dimensions.find((d) => d.dimension === 'security')?.findings).toBe(1);
    expect(index.dimensions).toHaveLength(9);
  });
});
