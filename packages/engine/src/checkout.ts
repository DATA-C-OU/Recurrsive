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

import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { excerptOf, isConfiguration, plural, redactSecretLines, renderExcerpt } from '#core';
import { canHold, runsOf, tableOf } from './runs-of-three.js';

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

/** How much of a file is looked at to tell whether it is text, as git does it: an image, a font or a program has a zero byte there, and no lines to show. */
const TELLS_TEXT = 8_000;

/** Reads the files of one checkout as they are written, credentials too: for this module, which shows none of it unredacted. */
class Reader {
  /** Where each directory really is: null for one that leads out of the checkout. Asked once, not once for each of its files. */
  private readonly directories = new Map<string, Promise<string | null>>();
  private readonly realRoot: Promise<string>;

  constructor(root: string) {
    this.realRoot = realpath(root);
    this.realRoot.catch(() => undefined); // a root that is not there is said by each file, which cannot be read
  }

  /** What a regular text file holds, or null when it cannot or may not be read. */
  async text(file: string): Promise<string | null> {
    try {
      const root = await this.realRoot;
      const full = path.resolve(root, file);
      if (!within(root, full) || !(await this.inside(root, path.dirname(full)))) return null;
      const stat = await lstat(full);
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null; // a symbolic link, a directory, a device
      const handle = await open(full);
      try {
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(TELLS_TEXT, stat.size)), 0, undefined, 0);
        return buffer.subarray(0, bytesRead).includes(0) ? null : await handle.readFile('utf8');
      } finally {
        await handle.close();
      }
    } catch {
      return null;
    }
  }

  /** Whether a directory is in the checkout by its real path too: a parent that is a link may lead anywhere. */
  private async inside(root: string, directory: string): Promise<boolean> {
    let real = this.directories.get(directory);
    if (!real) this.directories.set(directory, (real = realpath(directory).then((at) => (within(root, at) ? at : null), () => null)));
    return (await real) !== null;
  }
}

/**
 * The lines of a regular file inside the checkout (without the newline that
 * ends the file), credentials redacted, or null when it cannot or may not be
 * read: outside the checkout, a symbolic link, a directory, a device, not
 * text, or too large. Read without holding the thread: the reasoning step
 * runs on a server, beside the requests it answers.
 */
export async function readCheckoutLines(root: string, file: string): Promise<string[] | null> {
  const text = await new Reader(root).text(file);
  return text === null ? null : linesAsShown(file, text);
}

/** The lines of a file as they may be shown, sent or kept: credentials redacted, a line too long to read said to be one. */
export function linesAsShown(file: string, text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop(); // the newline that ends the file is not a line
  return redactSecretLines(lines.map((l) => (l.length > MAX_READ_LINE_CHARS ? `[${plural(l.length, 'character')} on this line, not read]` : l)), isConfiguration(file));
}

/** Files read at once while a checkout is loaded. */
const READ_AT_ONCE = 16;

/** A file as it was read, what it can hold, and its lines once they were asked for. */
interface Loaded {
  text: string;
  table: Uint32Array;
  lines?: string[];
}

/**
 * The files of a checkout that a reasoning step reads: loaded first, a few
 * at a time and without holding the thread, then served from memory to the
 * step's code, which searches all of them many times over and shows the lines
 * of a few. So a file is redacted when its lines are asked for, which is the
 * costly part of reading it, and searched as it is written.
 */
export class Checkout {
  private readonly read = new Map<string, Loaded | null>();
  private readonly searched = new Map<string, ReadonlySet<string>>();

  constructor(readonly root: string) {}

  /** Read the files not read yet. */
  async load(files: Iterable<string>): Promise<void> {
    const pending = [...new Set(files)].filter((f) => !this.read.has(f));
    if (pending.length > 0) this.searched.clear(); // what was searched is no longer all there is
    const reader = new Reader(this.root);
    const next = async (): Promise<void> => {
      for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
        const text = await reader.text(file);
        this.read.set(file, text === null ? null : { text, table: tableOf(text) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, pending.length) }, next));
  }

  /**
   * A file's lines as they may be shown: null when it cannot or may not be
   * read. Never reads: a file that was not loaded is a mistake of the code
   * that asks, and saying it cannot be read would be a wrong answer, not a
   * slow one.
   */
  lines(file: string): string[] | null {
    const loaded = this.loaded(file);
    if (!loaded) return null;
    return (loaded.lines ??= linesAsShown(file, loaded.text));
  }

  /**
   * Whether a text, or what a pattern describes, stands in a file as it is written. It says where to look
   * and never what is there: a credential may hold it, or a line too long to
   * read, so whoever asks reads {@link lines} for the answer.
   */
  mayHold(file: string, text: string | RegExp): boolean {
    const written = this.loaded(file)?.text;
    return written !== undefined && (typeof text === 'string' ? written.includes(text) : text.test(written));
  }

  /** The files loaded that may hold a text ({@link mayHold}), searched once for each text. */
  thatMayHold(text: string): ReadonlySet<string> {
    let found = this.searched.get(text);
    if (!found) {
      const runs = runsOf(text);
      found = new Set([...this.read].filter(([, loaded]) => loaded && canHold(loaded.table, runs) && loaded.text.includes(text)).map(([file]) => file));
      this.searched.set(text, found);
    }
    return found;
  }

  private loaded(file: string): Loaded | null {
    const loaded = this.read.get(file);
    if (loaded === undefined) throw new Error(`${file} was asked for before it was read from the checkout`);
    return loaded;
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
