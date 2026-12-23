/**
 * Whether a path can be a project's root, and whether what a command keeps
 * can be written where it goes: the commands that read a project (analyze,
 * init) find out before they write or read a thing.
 */

import { existsSync, statSync } from 'node:fs';
import { access, constants } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Why a path cannot be a project's root, or null when it can: it must be a directory that exists. */
export function projectDirProblem(path: string): string | null {
  try {
    return statSync(path).isDirectory() ? null : `Not a directory: ${path} (give the project's root directory)`;
  } catch {
    return `Path does not exist: ${path}`;
  }
}

/**
 * Refuses, as the system would, a directory that could not be written or created (output/failure.ts says it in
 * words): asked before the work whose result goes there, so that minutes of reading are not spent on an analysis
 * that cannot be kept.
 */
export async function writable(dir: string): Promise<void> {
  let existing = dir;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  await access(existing, constants.W_OK);
}
