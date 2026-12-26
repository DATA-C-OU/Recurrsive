/**
 * What a checkout's files say, for whoever shows or sends their lines: the
 * code kept with an analysis, the excerpts and lookups of the reasoning
 * step. One reader, because what it refuses matters: only regular files
 * inside the analyzed checkout are read, paths are resolved through symbolic
 * links before the check, and a link (to /proc/self/environ, the server's
 * data, …) is never read. No credential inside the checkout leaves it
 * either: every line is redacted as it is read (`redactSecretLines`, the
 * engine's secret patterns), so the location of a hardcoded key shows its
 * first characters and its length, never the key.
 */

import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { excerptOf, isConfiguration, plural, redactSecretLines, renderExcerpt } from '@recurrsive/core';

function within(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Files larger than this are not read for excerpts or lookups. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/**
 * A line longer than this (minified code, an embedded blob) is not read: it
 * is replaced by a note of its length. Only its beginning could be shown, and
 * the redaction's work on a line grows with its length, so this bounds what
 * one committed file can cost the server.
 */
const MAX_READ_LINE_CHARS = 2_000;

/**
 * The lines of a regular file inside the checkout (without the newline that
 * ends the file), credentials redacted, or null when it cannot or may not be
 * read: outside the checkout, a symbolic link, a directory, a device, or too
 * large. Read without holding the thread: the reasoning step runs on a
 * server, beside the requests it answers. Every line an excerpt or a
 * debate's lookup shows comes through here.
 */
export async function readCheckoutLines(root: string, file: string): Promise<string[] | null> {
  let text: string;
  try {
    const realRoot = await realpath(root);
    const full = path.resolve(realRoot, file);
    if (!within(realRoot, full)) return null;
    const stat = await lstat(full);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null; // a symbolic link, a directory, a device
    if (!within(realRoot, await realpath(full))) return null; // a parent directory that is a link
    text = await readFile(full, 'utf8');
  } catch {
    return null;
  }
  return linesAsShown(file, text);
}

/** The lines of a file as they may be shown, sent or kept: credentials redacted, a line too long to read said to be one. */
export function linesAsShown(file: string, text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop(); // the newline that ends the file is not a line
  return redactSecretLines(lines.map((l) => (l.length > MAX_READ_LINE_CHARS ? `[${plural(l.length, 'character')} on this line, not read]` : l)), isConfiguration(file));
}

/** Files read at once while a checkout is loaded. */
const READ_AT_ONCE = 16;

/**
 * The files of a checkout that a reasoning step reads: loaded first, a few
 * at a time and without holding the thread, then served from memory to the
 * step's code, which reads them line by line many times over.
 */
export class Checkout {
  private readonly read = new Map<string, string[] | null>();

  constructor(readonly root: string) {}

  /** Read the files not read yet. */
  async load(files: Iterable<string>): Promise<void> {
    const pending = [...new Set(files)].filter((f) => !this.read.has(f));
    const next = async (): Promise<void> => {
      for (let file = pending.pop(); file !== undefined; file = pending.pop()) this.read.set(file, await readCheckoutLines(this.root, file));
    };
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, pending.length) }, next));
  }

  /**
   * A file's lines as loaded: null when it cannot or may not be read. Never
   * reads: a file that was not loaded is a mistake of the code that asks,
   * and saying it cannot be read would be a wrong answer, not a slow one.
   */
  lines(file: string): string[] | null {
    if (!this.read.has(file)) throw new Error(`${file} was asked for before it was read from the checkout`);
    return this.read.get(file) ?? null;
  }
}

/**
 * The code a location points at, numbered: from `line` to `endLine` (the
 * whole call, function or file the rule found, when it gave a range; else
 * `line` alone) with a few lines either side. A construct too long to show is
 * given as its beginning and its end, with one line saying which lines are
 * left out, so a reader can tell "not there" from "not shown". Null when the
 * file cannot or may not be read.
 */
export function sourceExcerpt(checkout: Checkout, file: string, line: number, endLine?: number): string | null {
  const lines = checkout.lines(file);
  const excerpt = lines ? excerptOf(lines, line, endLine) : null;
  return excerpt ? renderExcerpt(excerpt) : null;
}
