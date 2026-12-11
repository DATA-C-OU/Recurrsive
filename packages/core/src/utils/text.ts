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

/** A version as its numbers and what follows them: `1.10.2-rc.1` → [[1, 10, 2], '-rc.1']. */
function versionParts(version: string): [number[], string] {
  const numbers = /^v?(\d+(?:\.\d+)*)/.exec(version);
  return [(numbers?.[1] ?? '').split('.').filter(Boolean).map(Number), version.slice(numbers?.[0].length ?? 0)];
}

/** What follows a version's numbers marks a release before it: semver's `-rc.1`, Python's `rc1`, `a2`, `b1`, `.dev3`. A build tag (`+build`) or a post-release does not. */
const isPreRelease = (rest: string): boolean => /^(-|\.?(a|b|c|rc|alpha|beta|pre|preview|dev)\d*(\b|$))/i.test(rest);

/**
 * Whether version `a` comes before `b`: by their numbers, and for the same
 * numbers a pre-release before the release it leads to (`4.0.0-rc.1` before
 * `4.0.0`), two pre-releases by their tags. Enough to tell which of two
 * releases is the later one, in any ecosystem.
 */
export function versionBefore(a: string, b: string): boolean {
  const [[x, restA], [y, restB]] = [versionParts(a), versionParts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  const [preA, preB] = [isPreRelease(restA), isPreRelease(restB)];
  if (preA !== preB) return preA;
  return preA && restA.localeCompare(restB, 'en', { numeric: true }) < 0;
}
