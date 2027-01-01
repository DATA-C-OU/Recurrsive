/**
 * Which directories the API may analyze.
 *
 * - Local paths are allowed only under the roots listed in
 *   ALLOWED_PATHS (comma-separated). Unset means none: an API
 *   caller can never point the server at its own installation or data.
 *   Symlinks are resolved first and matching is per path segment, so
 *   `/srv/repos` does not admit `/srv/repos-private` or a link out of it.
 * - A server that is one person's, on their own computer (personal.ts),
 *   analyzes any folder they can read.
 * - Git URLs are cloned by the server into its clone directory
 *   (CLONE_DIR, default `<tmp>/<product>-repos`), which is
 *   trusted because the server chose the path.
 */

import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { PRODUCT } from '#core';
import { isPersonal } from '../config/personal.js';

export function cloneRoot(): string {
  return path.resolve(process.env[PRODUCT.setting('CLONE_DIR')] || path.join(tmpdir(), `${PRODUCT.id}-repos`));
}

export function allowedRoots(): string[] {
  return (process.env[PRODUCT.setting('ALLOWED_PATHS')] ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));
}

/** `child` is `root` or inside it (segment-aware). */
export function isWithin(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export type LocalPathCheck = { ok: true; path: string } | { ok: false; reason: string };

/** Resolve a caller-supplied local path and check it against the allowed roots. */
export async function checkLocalPath(input: string): Promise<LocalPathCheck> {
  // A person's own server reads what they can
  const anywhere = isPersonal();
  const roots = allowedRoots();
  if (roots.length === 0 && !anywhere) {
    return { ok: false, reason: `Analyzing local paths is disabled on this server (set ${PRODUCT.setting('ALLOWED_PATHS')}). Use a git URL instead.` };
  }
  if (!path.isAbsolute(input)) return { ok: false, reason: `"${input}" is not an absolute path.` };
  let real: string;
  try {
    real = await realpath(input);
  } catch {
    return { ok: false, reason: `"${input}" does not exist.` };
  }
  // Roots may themselves be symlinks (e.g. /tmp on macOS)
  const realRoots = await Promise.all(roots.map((r) => realpath(r).catch(() => r)));
  if (!anywhere && !realRoots.some((root) => isWithin(root, real))) {
    return { ok: false, reason: `"${input}" is not under an allowed directory (${roots.join(', ')}).` };
  }
  return { ok: true, path: real };
}
