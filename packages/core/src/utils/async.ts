/**
 * @module @recurrsive/core/utils/async
 *
 * Work over a list in batches.
 *
 * @packageDocumentation
 */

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
    results.push(...batchResults);
  }

  return results;
}
