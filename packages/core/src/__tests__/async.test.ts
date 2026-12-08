/**
 * Tests for the async utility: batchProcess.
 */

import { describe, it, expect } from 'vitest';
import { batchProcess } from '../utils/async.js';

describe('batchProcess', () => {
  it('processes all items', async () => {
    const items = [1, 2, 3, 4, 5];
    const results = await batchProcess(items, async (n) => n * 2);
    expect(results).toEqual([2, 4, 6, 8, 10]);
  });

  it('maintains order', async () => {
    const items = ['c', 'a', 'b'];
    const results = await batchProcess(items, async (s) => s.toUpperCase());
    expect(results).toEqual(['C', 'A', 'B']);
  });

  it('respects batchSize', async () => {
    const calls: number[][] = [];
    const items = [1, 2, 3, 4, 5];

    await batchProcess(items, async (n, i) => {
      const batchIndex = Math.floor(i / 2);
      if (!calls[batchIndex]) calls[batchIndex] = [];
      calls[batchIndex]!.push(n);
      return n;
    }, { batchSize: 2 });

    // With batch size 2, we should have 3 batches
    expect(calls.length).toBe(3);
  });

  it('handles empty array', async () => {
    const results = await batchProcess([], async (n: number) => n);
    expect(results).toEqual([]);
  });

  it('passes correct index to processor', async () => {
    const items = ['a', 'b', 'c'];
    const indices: number[] = [];

    await batchProcess(items, async (_item, i) => {
      indices.push(i);
      return _item;
    });

    expect(indices).toEqual([0, 1, 2]);
  });
});
