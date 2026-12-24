/**
 * A variable a program gives its own environment a value for is its own to
 * give, unless it is one it was given: code that reads `DATABASE_URL`, makes
 * something of it and writes it back only passes it on, and whoever runs the
 * program still provides it. One reading for every language.
 */

import type { EnvVarFact } from '@recurrsive/core';

/**
 * The variables of a file without those it writes back.
 *
 * @param worked - The ones the file gives its own environment a value it works out for: a text written there is no answer to what was read.
 */
export function withoutPassedOn(variables: readonly EnvVarFact[], worked: ReadonlySet<EnvVarFact>): EnvVarFact[] {
  if (worked.size === 0) return [...variables];
  const read = new Set(variables.filter((v) => !v.sets).map((v) => `${v.loc.file}\0${v.name}`));
  return variables.filter((v) => !worked.has(v) || !read.has(`${v.loc.file}\0${v.name}`));
}
