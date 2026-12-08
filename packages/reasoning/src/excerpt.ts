/**
 * Source excerpts for explanations: the numbered lines a location points at,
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

/** Lines shown either side of what a location points at. */
const CONTEXT = 3;

/** Lines shown for one location, at most. */
export const MAX_EXCERPT_LINES = 60;

/** Of those, how many come from the end of a construct too long to show whole. */
const TAIL_LINES = 12;

/**
 * The code a location points at, numbered: from `line` to `endLine` (the
 * whole call, function or file the rule found, when it gave a range; else
 * `line` alone) with a few lines either side. A construct too long to show is
 * given as its beginning and its end, with one line saying which lines are
 * left out, so a reader can tell "not there" from "not shown". Null when the
 * file cannot or may not be read.
 */
export function readSourceExcerpt(root: string, file: string, line: number, endLine?: number): string | null {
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
  if (lines.at(-1) === '') lines.pop(); // the newline that ends the file is not a line
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return null;
  const last = endLine !== undefined && Number.isInteger(endLine) && endLine > line ? Math.min(endLine, lines.length) : line;
  const from = Math.max(1, line - CONTEXT);
  const to = Math.min(lines.length, last + CONTEXT);
  const numbered = (a: number, b: number): string[] => lines.slice(a - 1, b).map((l, i) => `${String(a + i).padStart(5)} | ${l.slice(0, 200)}`);
  if (to - from + 1 <= MAX_EXCERPT_LINES) return numbered(from, to).join('\n');
  const headEnd = from + (MAX_EXCERPT_LINES - TAIL_LINES - 1) - 1;
  const tailStart = to - TAIL_LINES + 1;
  return [...numbered(from, headEnd), `      | … lines ${headEnd + 1}–${tailStart - 1} not shown …`, ...numbered(tailStart, to)].join('\n');
}
