/**
 * Source excerpts for explanations: a few numbered lines around a location,
 * read only from regular files inside the analysed checkout. They are sent to
 * the model provider with the evidence, so nothing outside the checkout may
 * reach them: paths are resolved through symbolic links before the check, and
 * a link (to /proc/self/environ, the server's data, …) is never read.
 */

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

function within(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Lines `line - context` to `line + context` of `file` (relative to `root`), numbered; null when it cannot or may not be read. */
export function readSourceExcerpt(root: string, file: string, line: number, context = 4): string | null {
  let text: string;
  try {
    const realRoot = realpathSync(root);
    const full = path.resolve(realRoot, file);
    if (!within(realRoot, full)) return null;
    if (!lstatSync(full).isFile()) return null; // a symbolic link, a directory, a device
    if (!within(realRoot, realpathSync(full))) return null; // a parent directory that is a link
    text = readFileSync(full, 'utf8');
  } catch {
    return null;
  }
  const lines = text.split('\n');
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return null;
  const from = Math.max(1, line - context);
  const to = Math.min(lines.length, line + context);
  return lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)} | ${l.slice(0, 200)}`).join('\n');
}
