/**
 * @module @recurrsive/core/utils/text
 *
 * Words around numbers, said the same way on every surface.
 */

/**
 * A count with its noun: "1 finding", "3 findings", "1 opportunity",
 * "2 opportunities". Every count a person reads goes through it, so none says
 * "1 findings" (a guard test scans the sources for counts that do not).
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
