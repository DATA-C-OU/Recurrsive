/**
 * A list as long as the analyzed repository makes it, used without handing
 * it to a call as that call's arguments. `into.push(...items)` and
 * `Math.max(...numbers)` pass each item as an argument, and a call takes
 * about 120,000 of them: a repository with more imports, routes or findings
 * than that ended its analysis with "Maximum call stack size exceeded".
 * No source of the product spreads a list into a call
 * (packages/engine/src/__tests__/source-guards.test.ts).
 */

/** Adds every item of one list to another, however many there are. */
export function appendAll<T>(into: T[], items: Iterable<T>): void {
  for (const item of items) into.push(item);
}

/** The largest of the numbers, however many there are; `otherwise` when there are none. */
export function largest(numbers: Iterable<number>, otherwise = -Infinity): number {
  let most = otherwise;
  for (const n of numbers) if (n > most) most = n;
  return most;
}
