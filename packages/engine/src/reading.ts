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
 *
 * The time a file is given is the reader's own. The watch that stops a
 * reader counts the clock, and a machine busy with other work lets the
 * clock run while the reader waits its turn: a file that reads in half a
 * second ran out of six on a loaded machine, and its routes were gone from
 * that analysis alone. So when the clock runs out, the processor time the
 * reading thread had is what says who was slow. A reader held by its file
 * takes all the time it is given; one that had less than half of it was
 * kept waiting, and reads the file once more with the watch stretched by
 * how slow the machine was. What a repository is read to hold does not
 * depend on what else the machine was doing.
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

/** How far the watch is stretched at most for a reader the machine kept waiting: a file is read in its time, or in eight times as long once more. */
const SLOWEST = 8;

/** How slow the machine is taken to be while a file is read once more: what a reader that keeps a watch of its own stretches it by. */
let slowness = 1;

/** A time a reader gives itself on a file, stretched like the reading's own while the file is read once more on a slow machine. */
export function stretched(time: number): number {
  return time * slowness;
}

/**
 * The watch of a reader that keeps its own ran out on a file (a parser that
 * is told its time before it starts): thrown with the time it had given, in
 * milliseconds, and the words a person reads.
 */
export class OutOfTime extends Error {
  constructor(message: string, readonly given: number) {
    super(message);
  }
}

/** The processor time the reading thread has had, in milliseconds: the process's where the runtime does not count a thread's. */
function processorTime(): number {
  const used = typeof process.threadCpuUsage === 'function' ? process.threadCpuUsage() : process.cpuUsage();
  return (used.user + used.system) / 1000;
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
    // The runtime takes whole milliseconds: a watch stretched by how slow the machine was is a fraction
    RUN.runInThisContext({ timeout: Math.max(1, Math.ceil(ms)) });
  } finally {
    Reflect.set(globalThis, SLOT, outer);
  }
  for (const value of made) return value;
  throw new Error('the reader was not run');
}

const seconds = (ms: number): string => `${Math.max(1, Math.round(ms / 1000))} s`;

/** Whether an error is a reader's time being up: the runtime stopping it, or its own watch. */
function isTimeout(err: unknown): boolean {
  return err instanceof OutOfTime || (typeof err === 'object' && err !== null && 'code' in err && err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT');
}

/** When a reader was started on a file: on the clock, and in the processor time its thread had had. */
interface Start { clock: number; processor: number }

/** Why a reader gave nothing of a file, as a person reads it. */
function why(err: unknown, ms: number): string {
  if (err instanceof OutOfTime) return err.message;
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

  /**
   * @param afterFailure What puts the readers back as they were before a file they did not finish (a parser keeps what it was doing).
   * @param processor The processor time the reading thread has had, in milliseconds.
   */
  constructor(private readonly afterFailure: () => void = () => undefined, private readonly processor: () => number = processorTime) {}

  private now(): Start {
    return { clock: performance.now(), processor: this.processor() };
  }

  /**
   * Whether a reader whose time ran out had had that time: all of it on the
   * clock, and at least half of it from the processor. A reader that had less
   * was kept waiting by the machine, and its file is not the one at fault.
   */
  private hadItsTime(err: unknown, own: number, since: Start): boolean {
    const given = err instanceof OutOfTime ? err.given : own;
    return performance.now() - since.clock >= given && this.processor() - since.processor >= given / 2;
  }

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
      return this.inItsTime(ms, read);
    } catch (err) {
      this.failed(file.path, err, ms);
      return otherwise;
    }
  }

  /**
   * What `read` gives within `ms`. When the time runs out on a reader the
   * machine kept waiting, the file is read once more, the watch stretched by
   * how slow the machine was (at most {@link SLOWEST} times): twice at most,
   * so a file still ends.
   */
  private inItsTime<T>(ms: number, read: () => T): T {
    const started = this.now();
    try {
      return within(ms, read);
    } catch (err) {
      if (!isTimeout(err) || this.hadItsTime(err, ms, started)) throw err;
      this.afterFailure();
      const slow = (performance.now() - started.clock) / Math.max(1, this.processor() - started.processor);
      const outer = slowness;
      slowness = Math.min(SLOWEST, Math.max(2, slow));
      try {
        return within(ms * slowness, read);
      } finally {
        slowness = outer;
      }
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
   * before it had had its own (the ones before it were slow, or the machine
   * was) is read once more, alone.
   */
  each<F extends ReadFile, T>(files: readonly F[], read: (files: F[]) => T[]): T[] {
    const made: T[] = [];
    let from = 0;
    while (from < files.length) {
      const some = files.slice(from, from + FILES_AT_A_TIME);
      const kept: T[][] = [];
      let started = this.now();
      try {
        within(timeFor(some.reduce((bytes, file) => bytes + file.bytes, 0)), () => {
          for (const file of some) {
            started = this.now();
            kept.push(read([file]));
          }
        });
      } catch (err) {
        // As many as were read to their end came before the one that was being read
        const file = some[kept.length];
        if (file) {
          const own = timeFor(file.bytes);
          if (isTimeout(err) && !this.hadItsTime(err, own, started)) {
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
