/**
 * Whether a path can be a project's root: the commands that read a project
 * (analyze, init) refuse anything else before they write or read a thing.
 */

import { statSync } from 'node:fs';

/** Why a path cannot be a project's root, or null when it can: it must be a directory that exists. */
export function projectDirProblem(path: string): string | null {
  try {
    return statSync(path).isDirectory() ? null : `Not a directory: ${path} (give the project's root directory)`;
  } catch {
    return `Path does not exist: ${path}`;
  }
}
