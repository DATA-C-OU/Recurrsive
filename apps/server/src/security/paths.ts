/**
 * Which directories the API may analyse.
 *
 * - Local paths are allowed only under the roots listed in
 *   RECURRSIVE_ALLOWED_PATHS (comma-separated). Unset means none: an API
 *   caller can never point the server at its own installation or data.
 *   Symlinks are resolved first and matching is per path segment, so
 *   `/srv/repos` does not admit `/srv/repos-private` or a link out of it.
 * - Git URLs are cloned by the server into its clone directory
 *   (RECURRSIVE_CLONE_DIR, default `<tmp>/recurrsive-repos`), which is
 *   trusted because the server chose the path.
 */

import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

export function cloneRoot(): string {
  return path.resolve(process.env['RECURRSIVE_CLONE_DIR'] || path.join(tmpdir(), 'recurrsive-repos'));
}

export function allowedRoots(): string[] {
  return (process.env['RECURRSIVE_ALLOWED_PATHS'] ?? '')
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
  const roots = allowedRoots();
  if (roots.length === 0) {
    return { ok: false, reason: 'Analysing local paths is disabled on this server (set RECURRSIVE_ALLOWED_PATHS). Use a git URL instead.' };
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
  if (!realRoots.some((root) => isWithin(root, real))) {
    return { ok: false, reason: `"${input}" is not under an allowed directory (${roots.join(', ')}).` };
  }
  return { ok: true, path: real };
}
