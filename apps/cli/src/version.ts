/** Which build of the command line runs here. */

import { readFileSync } from 'node:fs';
import { VERSION } from '#core';

/** The commit this copy was packed from, where whoever packed it wrote it down (`gitHead`, as npm calls it): a copy a server handed out says it, a checkout has git to ask. */
export function packedFrom(): string | null {
  const { gitHead } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { gitHead?: string };
  return gitHead ?? null;
}

/** As `--version` says it: `0.5.7 (1a2b3c4)`. */
export function versionHere(): string {
  const commit = packedFrom();
  return `${VERSION}${commit ? ` (${commit.slice(0, 7)})` : ''}`;
}
