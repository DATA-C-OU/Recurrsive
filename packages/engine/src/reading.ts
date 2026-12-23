/**
 * One file of a repository, read by code that may not manage it.
 *
 * An analysis reads what nobody here wrote, on a server other analyses wait
 * behind. Whatever reads a file's content (a parser, a manifest's reader, a
 * pattern run over its text) does it through a {@link Reading}: when the
 * reader throws on the file, or the file holds it longer than a file of its
 * size is given, nothing of that file is kept and the file is named among
 * those not read, with why. The rest of the repository is read all the same.
 * A reader left to itself ended the whole analysis on a `package.json` that
 * holds `null`, and was held for half a minute by thirty comments at the top
 * of a file.
 */

import vm from 'node:vm';

/** How long one file may hold a reader: three seconds, and ten more for each megabyte of it. */
const FILE_MS = 3000;
const MS_PER_BYTE = 0.01;
/** How many files are read under one watch. */
const FILES_AT_A_TIME = 64;

/** The time a file of `bytes` is given. */
export function timeFor(bytes: number): number {
  return Math.round(FILE_MS + bytes * MS_PER_BYTE);
}

/**
 * How many routes a project is read to have. No project read so far has a
 * thirtieth of it; a file whose controllers multiply four hundred paths by
 * four hundred did, and the rules that pair routes then held an analysis for
 * minutes and a gigabyte.
 */
export const MAX_ROUTES = 50_000;

const SLOT = Symbol.for('recurrsive.reading');
/** Runs what the slot holds: a script is what the runtime can stop from outside when its time is up, whatever code it calls. */
const RUN = new vm.Script(`globalThis[Symbol.for('recurrsive.reading')]()`);

/** Runs `work` and gives what it gives; throws when it throws, and when it has not ended after `ms`. */
function within<T>(ms: number, work: () => T): T {
  const outer: unknown = Reflect.get(globalThis, SLOT);
  const made: T[] = [];
  Reflect.set(globalThis, SLOT, () => { made.push(work()); });
  try {
    RUN.runInThisContext({ timeout: Math.max(1, ms) });
  } finally {
    Reflect.set(globalThis, SLOT, outer);
  }
  for (const value of made) return value;
  throw new Error('the reader was not run');
}

const seconds = (ms: number): string => `${Math.max(1, Math.round(ms / 1000))} s`;

/** Whether an error is the runtime stopping a reader whose time was up. */
function isTimeout(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
}

/** Why a reader gave nothing of a file, as a person reads it. */
function why(err: unknown, ms: number): string {
  if (isTimeout(err)) return `reading it took longer than the ${seconds(ms)} a file of its size is given`;
  // The stack ran out: how deep that is depends on what ran before, so it is said one way
  if (err instanceof RangeError && /call stack/i.test(err.message)) return 'it is nested deeper than it can be read';
  return err instanceof Error ? err.message : String(err);
}

/** A file as a reading knows it: where it is, and how large. */
export interface ReadFile {
  path: string;
  bytes: number;
}

export class Reading {
  /** The files a reader gave nothing of, each with why. */
  readonly notRead: Array<{ file: string; error: string }> = [];

  /** @param afterFailure What puts the readers back as they were before a file they did not finish (a parser keeps what it was doing). */
  constructor(private readonly afterFailure: () => void = () => undefined) {}

  private failed(file: string, err: unknown, ms: number): void {
    this.afterFailure();
    const error = why(err, ms);
    // Several readers read one file (its code and its comments, a configuration's paths and its compiler): it is named once for one reason
    if (!this.notRead.some((named) => named.file === file && named.error === error)) this.notRead.push({ file, error });
  }

  /**
   * What `read` makes of a file, or `otherwise` with the file named among
   * those not read: when it throws, and when it has not ended in the time a
   * file of its size is given.
   */
  file<T>(file: ReadFile, read: () => T, otherwise: T): T {
    const ms = timeFor(file.bytes);
    try {
      return within(ms, read);
    } catch (err) {
      this.failed(file.path, err, ms);
      return otherwise;
    }
  }

  /**
   * What a reader makes of each of the files, for a reader that reads each
   * file by itself. It is given them one after another, a few under one
   * watch with the time their sizes are given together (a watch costs a
   * tenth of a millisecond to set, which a file each would pay twenty
   * thousand times). When the reader throws on a file, or the time runs out
   * on one, that file is the one at fault: those before it were read, and
   * the reading goes on with those after it. A file the time ran out on
   * before it had had its own (the ones before it were slow) is read once
   * more, alone.
   */
  each<F extends ReadFile, T>(files: readonly F[], read: (files: F[]) => T[]): T[] {
    const made: T[] = [];
    let from = 0;
    while (from < files.length) {
      const some = files.slice(from, from + FILES_AT_A_TIME);
      const kept: T[][] = [];
      let started = 0;
      try {
        within(timeFor(some.reduce((bytes, file) => bytes + file.bytes, 0)), () => {
          for (const file of some) {
            started = performance.now();
            kept.push(read([file]));
          }
        });
      } catch (err) {
        // As many as were read to their end came before the one that was being read
        const file = some[kept.length];
        if (file) {
          const own = timeFor(file.bytes);
          if (isTimeout(err) && performance.now() - started < own) {
            this.afterFailure();
            kept.push(this.file(file, () => read([file]), []));
          } else {
            this.failed(file.path, err, own);
            kept.push([]);
          }
        }
      }
      for (const ofOne of kept) for (const one of ofOne) made.push(one);
      from += Math.max(1, kept.length);
    }
    return made;
  }
}
