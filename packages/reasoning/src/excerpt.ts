/**
 * Source excerpts for explanations: the numbered lines a location points at,
 * read only from regular files inside the analyzed checkout. They are sent to
 * the model provider with the evidence, so nothing outside the checkout may
 * reach them: paths are resolved through symbolic links before the check, and
 * a link (to /proc/self/environ, the server's data, …) is never read. And no
 * credential inside it reaches the provider either: every line is redacted as
 * it is read (`redactSecretLines`, the engine's secret patterns), so the
 * location of a hardcoded key shows its first characters and its length, never
 * the key.
 */

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { plural, redactSecretLines } from '@recurrsive/core';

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

/** Characters shown of one line. */
const MAX_LINE_CHARS = 200;

/** Files larger than this are not read for excerpts or lookups. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/**
 * A line longer than this (minified code, an embedded blob) is not read: it
 * is replaced by a note of its length. Only its first MAX_LINE_CHARS could be
 * shown, and the redaction's work on a line grows with its length, so this
 * bounds what one committed file can cost the server.
 */
export const MAX_READ_LINE_CHARS = 2_000;

/**
 * The lines of a regular file inside the checkout (without the newline that
 * ends the file), credentials redacted, or null when it cannot or may not be
 * read: outside the checkout, a symbolic link, a directory, a device, or too
 * large. Every line an excerpt or a debate's lookup shows comes through here.
 */
export function readCheckoutLines(root: string, file: string): string[] | null {
  let text: string;
  try {
    const realRoot = realpathSync(root);
    const full = path.resolve(realRoot, file);
    if (!within(realRoot, full)) return null;
    const stat = lstatSync(full);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null; // a symbolic link, a directory, a device
    if (!within(realRoot, realpathSync(full))) return null; // a parent directory that is a link
    text = readFileSync(full, 'utf8');
  } catch {
    return null;
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop(); // the newline that ends the file is not a line
  return redactSecretLines(lines.map((l) => (l.length > MAX_READ_LINE_CHARS ? `[${plural(l.length, 'character')} on this line, not read]` : l)));
}

/** Numbered lines of a file, some of them, with where a long stretch was left out. */
export interface Excerpt {
  lines: Array<{ n: number; text: string }>;
  /** Lines left out of a construct too long to show whole. */
  gap?: { from: number; to: number };
}

/** One line as every excerpt and lookup shows it, so a citation can name it. */
export function numberedLine(n: number, text: string): string {
  return `${String(n).padStart(5)} | ${text.slice(0, MAX_LINE_CHARS)}`;
}

/** Render an excerpt: numbered lines, and one line saying which were left out. */
export function renderExcerpt(e: Excerpt): string {
  const out: string[] = [];
  for (const l of e.lines) {
    if (e.gap && l.n === e.gap.to + 1) out.push(`      | … lines ${e.gap.from}–${e.gap.to} not shown …`);
    out.push(numberedLine(l.n, l.text));
  }
  return out.join('\n');
}

/**
 * From `line` to `endLine` (or `line` alone) with `context` lines either side,
 * cut to its beginning and its end when longer than `max` lines. Null when
 * `line` is not a line of the file.
 */
export function excerptOf(lines: readonly string[], line: number, endLine?: number, options: { context?: number; max?: number } = {}): Excerpt | null {
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return null;
  const context = options.context ?? CONTEXT;
  const max = options.max ?? MAX_EXCERPT_LINES;
  const last = endLine !== undefined && Number.isInteger(endLine) && endLine > line ? Math.min(endLine, lines.length) : line;
  const from = Math.max(1, line - context);
  const to = Math.min(lines.length, last + context);
  const take = (a: number, b: number) => lines.slice(a - 1, b).map((text, i) => ({ n: a + i, text: text.slice(0, MAX_LINE_CHARS) }));
  if (to - from + 1 <= max) return { lines: take(from, to) };
  const tail = Math.min(TAIL_LINES, Math.floor(max / 4));
  const headEnd = from + (max - tail - 1) - 1;
  const tailStart = to - tail + 1;
  return { lines: [...take(from, headEnd), ...take(tailStart, to)], gap: { from: headEnd + 1, to: tailStart - 1 } };
}

/**
 * The code a location points at, numbered: from `line` to `endLine` (the
 * whole call, function or file the rule found, when it gave a range; else
 * `line` alone) with a few lines either side. A construct too long to show is
 * given as its beginning and its end, with one line saying which lines are
 * left out, so a reader can tell "not there" from "not shown". Null when the
 * file cannot or may not be read.
 */
export function readSourceExcerpt(root: string, file: string, line: number, endLine?: number): string | null {
  const lines = readCheckoutLines(root, file);
  const excerpt = lines ? excerptOf(lines, line, endLine) : null;
  return excerpt ? renderExcerpt(excerpt) : null;
}
