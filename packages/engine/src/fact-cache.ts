/**
 * The facts of each file, kept from one analysis to the next. Extracting a
 * file's facts reads it alone (its path and its content; no other file, no
 * type checker), and it is most of an analysis's time: on a repository of
 * 2,699 files, 9.9 s of 11. A file whose content has not changed gives the
 * same facts, so they are kept under a key made of what produced them: the
 * extraction's own code (this package's extractors, the core they use, the
 * parser's version), the file's path and its content. Change any of them and
 * the file is read again: no version to remember to bump. A file beside the
 * product (a test) is read without the calls it makes, which nothing
 * follows: whether they were read is part of the key too.
 *
 * A cache is a file: a line that says what made it, then a line for each file's
 * facts, its key and the facts as JSON. It is never held as a whole. Opened,
 * where each line stands is kept; asked for, one line is read; kept, one is
 * written, to a file beside it that takes its place when the analysis is
 * done. The facts of a repository of 18,443 files come to 389 MB: read and
 * written in one piece they took 1.1 GB of the analysis's memory, and the
 * text of a somewhat larger one is longer than JavaScript can hold. What the
 * last analysis did not use is not carried over, so a deleted or changed
 * file's facts leave it.
 *
 * It helps an analysis and is never a condition of one: where nothing can be
 * written (a full disk, a home that is read-only) every file is read, and
 * {@link FileFactCache.notKept} says why.
 */

import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { extractorVersion } from './code-version.js';
import type { FileFacts } from './extract/file-facts.js';
import { asKept, fromKept, type KeptFacts } from './file-reader.js';
import { PRODUCT } from '#core';

/** Facts of files by their content, from one analysis to the next. */
export interface FactCache {
  /** Whether the facts of this file as it is now were kept. */
  has(path: string, content: string, followed?: boolean): boolean;
  /** The facts of this file as it is now, when they were kept; a fresh copy each time. */
  get(path: string, content: string, followed?: boolean): FileFacts | undefined;
  /** Keeps the facts of this file as it is now (a copy: what is done to them afterwards does not reach the cache). */
  set(path: string, content: string, facts: FileFacts, followed?: boolean): void;
}

const keyOf = (path: string, content: string, followed: boolean): string =>
  createHash('sha256').update(extractorVersion()).update('\0').update(path).update(followed ? '\0' : '\0\0').update(content).digest('hex');

/** Where one entry stands in the file: its first byte and how many it has. */
interface Stretch { at: number; bytes: number }

/** Bytes read at a time while the entries are found. */
const PIECE = 4 * 1024 * 1024;
const NEWLINE = 0x0a;
/** A key as it stands before its facts: its hexadecimal digits, and a space. */
const KEY = 64;

/** How long the file beside a cache goes unwritten before the analysis that wrote it is taken to have been ended midway. */
const ABANDONED_MS = 60 * 60 * 1000;

/** Takes away what analyses that were ended midway (out of memory, out of time, the machine restarted) left beside a cache. */
function clearAbandoned(cache: string): void {
  const folder = dirname(cache);
  for (const name of readdirSync(folder)) {
    if (!name.startsWith(`${basename(cache)}.`) || !name.endsWith('.tmp')) continue;
    const path = join(folder, name);
    const written = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (written !== undefined && Date.now() - written > ABANDONED_MS) rmSync(path, { force: true });
  }
}

const headOf = (version: string): string => `facts ${version}\n`;

/** Writes all of `line`: a write may take part of it. */
function writeWhole(file: number, line: Buffer): void {
  for (let done = 0; done < line.length;) done += writeSync(file, line, done);
}

/** Where each entry of a cache file stands, by its key; none for a file that other code made, or that is no cache. */
function entriesIn(file: number): Map<string, Stretch> {
  const entries = new Map<string, Stretch>();
  const head = Buffer.from(headOf(extractorVersion()));
  const first = Buffer.alloc(head.length);
  if (readSync(file, first, 0, head.length, 0) < head.length || !first.equals(head)) return entries;
  const piece = Buffer.alloc(PIECE);
  const key = Buffer.alloc(KEY);
  let line = head.length;
  for (let from = line; ;) {
    const read = readSync(file, piece, 0, PIECE, from);
    if (read === 0) return entries; // a last line without its end was cut short: it is none
    const got = piece.subarray(0, read);
    for (let end = got.indexOf(NEWLINE); end !== -1; end = got.indexOf(NEWLINE, end + 1)) {
      const after = from + end;
      readSync(file, key, 0, KEY, line);
      entries.set(key.toString('latin1'), { at: line, bytes: after - line });
      line = after + 1;
    }
    from += read;
  }
}

/**
 * A cache kept in one file. `open` finds what it has (a missing, unreadable
 * or older one is empty), `save` leaves in its place what this analysis used,
 * and `close` ends it: without a `save` before, the file stays as it was.
 */
export class FileFactCache implements FactCache {
  /** Files whose facts were kept. */
  reused = 0;
  /** Files read again. */
  extracted = 0;
  /** Why this analysis's facts are not kept, when they cannot be written. */
  notKept: string | undefined;
  /** What was asked for and found, to be carried over. */
  private readonly used = new Set<string>();
  /** What was kept now: its keys, written already. */
  private readonly written = new Set<string>();
  private aside: { path: string; file: number } | undefined;

  private constructor(private readonly path: string, private readonly file: number | undefined, private readonly kept: ReadonlyMap<string, Stretch>) {}

  static async open(path: string): Promise<FileFactCache> {
    let file: number | undefined;
    try {
      file = openSync(path, 'r');
      return new FileFactCache(path, file, entriesIn(file));
    } catch {
      // None yet, or not one that can be read: every file is
      if (file !== undefined) closeSync(file);
      return new FileFactCache(path, undefined, new Map());
    }
  }

  has(path: string, content: string, followed = true): boolean {
    return this.kept.has(keyOf(path, content, followed));
  }

  get(path: string, content: string, followed = true): FileFacts | undefined {
    const key = keyOf(path, content, followed);
    const line = this.lineOf(key);
    if (!line) return undefined;
    const facts = JSON.parse(line.subarray(KEY + 1).toString('utf8')) as KeptFacts;
    this.reused++;
    this.used.add(key);
    return fromKept(facts);
  }

  set(path: string, content: string, facts: FileFacts, followed = true): void {
    this.extracted++;
    const key = keyOf(path, content, followed);
    if (this.written.has(key)) return; // the same path and content give the same facts
    this.keeping((file) => writeWhole(file, Buffer.from(`${key} ${JSON.stringify(asKept(facts))}\n`)));
    this.written.add(key);
  }

  /** Leaves the facts this analysis used, and nothing else, in place of the file. When they are all it had, it is that already. */
  save(): void {
    const isThatAlready = this.written.size === 0 && this.used.size === this.kept.size && this.file !== undefined;
    if (!isThatAlready) {
      this.keeping((file) => {
        for (const key of this.used) {
          const line = this.written.has(key) ? undefined : this.lineOf(key);
          if (line) writeWhole(file, Buffer.concat([line, Buffer.of(NEWLINE)]));
        }
      });
      this.keeping((file, path) => {
        closeSync(file);
        this.aside = undefined;
        renameSync(path, this.path);
      });
    }
    this.close();
  }

  /** Gives back what it holds open, and what it wrote and did not leave in place. */
  close(): void {
    if (this.file !== undefined && !this.isClosed) closeSync(this.file);
    this.isClosed = true;
    this.discard();
  }

  private isClosed = false;

  /** An entry as it stands in the file, without the end of its line. */
  private lineOf(key: string): Buffer | undefined {
    const stretch = this.kept.get(key);
    if (!stretch || this.file === undefined || this.isClosed) return undefined;
    const line = Buffer.alloc(stretch.bytes);
    return readSync(this.file, line, 0, stretch.bytes, stretch.at) === stretch.bytes ? line : undefined;
  }

  /** Does `work` with the file that will take the cache's place; when that cannot be, nothing more of this analysis is kept. */
  private keeping(work: (file: number, path: string) => void): void {
    if (this.notKept !== undefined) return;
    try {
      const { file, path } = (this.aside ??= this.begin());
      work(file, path);
    } catch (err) {
      this.notKept = err instanceof Error ? err.message : String(err);
      this.discard();
    }
  }

  private begin(): { path: string; file: number } {
    mkdirSync(dirname(this.path), { recursive: true });
    clearAbandoned(this.path);
    const path = `${this.path}.${process.pid}.${createHash('sha256').update(String(process.hrtime.bigint())).digest('hex').slice(0, 8)}.tmp`;
    const file = openSync(path, 'w');
    writeSync(file, headOf(extractorVersion()));
    return { path, file };
  }

  private discard(): void {
    if (!this.aside) return;
    const { path, file } = this.aside;
    this.aside = undefined;
    closeSync(file);
    rmSync(path, { force: true });
  }
}

/** Where a person's own tools (the CLI, MCP) keep a repository's facts: the user's cache directory, never the repository. */
export function userFactCacheFile(repository: string): string {
  const base = process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, PRODUCT.id, 'facts', `${createHash('sha256').update(repository).digest('hex').slice(0, 16)}.json`);
}
