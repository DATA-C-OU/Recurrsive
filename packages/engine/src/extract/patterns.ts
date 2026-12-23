/**
 * Paths as text: the patterns a repository writes for tools that skip files
 * (a linter's ignore file, this product's own), before they are given to
 * what matches them, and a path without the slashes around it.
 */

/** A path, or a part of one, without the slashes around it. Read from its ends: as a pattern, each slash of a long run tried the run to its end. */
export function withoutSlashes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === '/') start++;
  while (end > start && text[end - 1] === '/') end--;
  return text.slice(start, end);
}

/**
 * How many `**` one pattern may hold. What matches such patterns takes a
 * time that multiplies with each `**`: ten of them, against one file forty
 * directories down, held an analysis for a minute. A pattern anyone writes
 * to name files holds one or two.
 */
export const MAX_DOUBLE_STARS = 3;

/** Whether a pattern is one that is matched: it holds no more `**` than a pattern may. */
export function isMatchable(pattern: string): boolean {
  let found = 0;
  for (let at = pattern.indexOf('**'); at >= 0; at = pattern.indexOf('**', at + 2)) if (++found > MAX_DOUBLE_STARS) return false;
  return true;
}
