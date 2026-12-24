/**
 * @module @recurrsive/core/utils/text
 *
 * Words around numbers, said the same way on every surface.
 */

import type { VersionRange } from '../types/facts.js';

/**
 * A count with its noun: "1 finding", "3 findings", "1 opportunity",
 * "2 opportunities". Every count a person reads goes through it, so none says
 * "1 findings" (a guard test scans the sources for counts that do not).
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Names in a sentence: `a`, `a and b`, `a, b and c`. */
export const listed = (names: readonly string[], last: 'and' | 'or' = 'and'): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}` : names.join(''));

/** A version as its numbers and what follows them: `1.10.2-rc.1` → [[1, 10, 2], '-rc.1']. */
function versionParts(version: string): [number[], string] {
  const numbers = /^v?(\d+(?:\.\d+)*)/.exec(version);
  return [(numbers?.[1] ?? '').split('.').filter(Boolean).map(Number), version.slice(numbers?.[0].length ?? 0)];
}

/** What follows a version's numbers marks a release before it: semver's `-rc.1`, Python's `rc1`, `a2`, `b1`, `.dev3`. A build tag (`+build`) or a post-release does not. */
const preReleaseTag = (rest: string): boolean => /^(-|\.?(a|b|c|rc|alpha|beta|pre|preview|dev)\d*(\b|$))/i.test(rest);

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
  const [preA, preB] = [preReleaseTag(restA), preReleaseTag(restB)];
  if (preA !== preB) return preA;
  return preA && restA.localeCompare(restB, 'en', { numeric: true }) < 0;
}

/** Whether a version is a pre-release (`4.0.0-rc.1`, `15.0.0-canary.56`, `2.0rc1`): one that comes before the release it leads to. */
export function isPreRelease(version: string): boolean {
  return preReleaseTag(versionParts(version)[1]);
}

/** Whether a version lies in any of the ranges. */
export function inVersionRanges(version: string, ranges: readonly VersionRange[]): boolean {
  return ranges.some((r) => !versionBefore(version, r.introduced)
    && (r.fixed !== undefined ? versionBefore(version, r.fixed) : r.lastAffected === undefined || !versionBefore(r.lastAffected, version)));
}

/**
 * The first version after `installed` that lies outside every one of the
 * range sets, among the versions the ranges name as where a span ends: a
 * release before a pre-release. Undefined when none does.
 */
export function firstVersionOutside(installed: string, rangeSets: ReadonlyArray<readonly VersionRange[]>): string | undefined {
  const later = [...new Set(rangeSets.flatMap((ranges) => ranges.flatMap((r) => (r.fixed ? [r.fixed] : []))))]
    .filter((v) => versionBefore(installed, v))
    .sort((a, b) => (versionBefore(a, b) ? -1 : versionBefore(b, a) ? 1 : 0));
  const clear = later.filter((v) => rangeSets.every((ranges) => !inVersionRanges(v, ranges)));
  return clear.find((v) => !isPreRelease(v)) ?? clear[0];
}
