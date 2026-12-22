/**
 * @module @recurrsive/core/utils/async
 *
 * Work over a list in batches, and in turns.
 *
 * @packageDocumentation
 */

import { appendAll } from './lists.js';

/**
 * Process items in batches with concurrency control.
 *
 * ```ts
 * const results = await batchProcess(items, processItem, { batchSize: 5 });
 * ```
 *
 * @param items - Items to process.
 * @param processor - Async function to apply to each item.
 * @param options - Batch options.
 * @returns Array of results in the same order as input.
 */
export async function batchProcess<T, R>(
  items: T[],
  processor: (item: T, index: number) => Promise<R>,
  options: { batchSize?: number } = {},
): Promise<R[]> {
  const { batchSize = 10 } = options;
  const results: R[] = [];

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map((item, j) => processor(item, i + j)),
    );
    appendAll(results, batchResults);
  }

  return results;
}

/**
 * Give the runtime a turn. What a native module frees when its objects are
 * collected (a parser's syntax tree) is freed between turns of the event
 * loop, never inside one: a loop that reads thousands of files without
 * yielding holds every tree it parsed until it ends. A long loop over files
 * awaits this every few of them, which also lets progress be reported and a
 * stop be heard.
 */
export function turn(): Promise<void> {
  return new Promise((resolve) => { setImmediate(resolve); });
}
