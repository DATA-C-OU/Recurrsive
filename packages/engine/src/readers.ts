/**
 * Several readers for an analysis that has much to read. A file is read by
 * itself, so many can be read at once; reading them is nine tenths of a first
 * analysis. The analysis asks for the facts of its files a few at a time and
 * some way ahead, takes them in its own order, and does everything else as it
 * does without them: with readers or without, however many, it gives the same.
 * They are a help and never a condition: what a reader does not give, for
 * whatever reason, the analysis reads itself.
 */

import { availableParallelism, totalmem } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { CodeFile } from './file-reader.js';

/** A file whose facts are asked for. */
export interface FileAsked extends CodeFile {
  bytes: number;
  followed: boolean;
}

/** Its facts as they are kept (`asKept`, as JSON), or nothing. */
export type FileGiven = Uint8Array<ArrayBuffer> | null;

/** At most this many: past it the reading waits for what the analysis does alone. */
const MOST = 4;
/** Memory of the machine for each: a reader holds a parser, the trees of the files it is at and their facts. */
const MEMORY_EACH = 2 * 2 ** 30;
/** What a reader may hold of JavaScript's memory, in megabytes; one that needs more ends, and its files are the analysis's. */
const HEAP_EACH_MB = 768;
/** A reader's stack, in megabytes: a little less than an analysis has by default, so that a file too deep for one is the analysis's to try, never the other way round. */
const STACK_EACH_MB = 1;
/** Less than this to read takes about as long as readers take to begin. */
const WORTH_BYTES = 2_000_000;

/** How many readers this machine is good for: its processors, and its memory (the container's, where it has a limit). */
export function readersHere(): number {
  const container = process.constrainedMemory();
  const memory = container > 0 ? Math.min(container, totalmem()) : totalmem();
  return Math.min(MOST, availableParallelism(), Math.floor(memory / MEMORY_EACH));
}

/** The reader's module, built next to this one; run from the sources (this package's own tests), the build's. */
const ENTRY = new URL(import.meta.url.endsWith('.ts') ? '../dist/reader.js' : './reader.js', import.meta.url);

interface Batch {
  files: readonly FileAsked[];
  give: (given: readonly FileGiven[]) => void;
}

export class Readers {
  private readonly idle: Worker[] = [];
  private readonly busy = new Map<Worker, Batch>();
  private readonly waiting: Batch[] = [];

  /**
   * Readers for that many bytes of files, or none where they would not help:
   * a machine for one alone, or little to read.
   *
   * @param count - How many; left out, as many as this machine is good for.
   */
  static forReading(bytes: number, count?: number): Readers | undefined {
    const readers = count ?? (bytes < WORTH_BYTES ? 0 : readersHere());
    return readers < 2 ? undefined : new Readers(readers);
  }

  private constructor(readonly count: number) {
    for (let i = 0; i < count; i++) this.begin();
  }

  private begin(): void {
    const reader = new Worker(ENTRY, { resourceLimits: { maxOldGenerationSizeMb: HEAP_EACH_MB, stackSizeMb: STACK_EACH_MB } });
    reader.unref(); // an analysis that ends on an error is not held by its readers
    reader.on('message', (given: FileGiven[]) => {
      const batch = this.busy.get(reader);
      this.busy.delete(reader);
      batch?.give(given);
      this.idle.push(reader);
      this.next();
    });
    // One that ended before it was told to (out of memory, or it could not begin) is not begun again
    const gone = (): void => {
      const batch = this.busy.get(reader);
      this.busy.delete(reader);
      const at = this.idle.indexOf(reader);
      if (at >= 0) this.idle.splice(at, 1);
      batch?.give(batch.files.map(() => null));
      if (this.busy.size + this.idle.length === 0) for (const left of this.waiting.splice(0)) left.give(left.files.map(() => null));
    };
    reader.on('error', gone);
    reader.on('exit', gone);
    this.idle.push(reader);
  }

  private next(): void {
    while (this.waiting.length > 0) {
      const reader = this.idle.pop();
      if (!reader) return;
      const batch = this.waiting.shift()!;
      this.busy.set(reader, batch);
      reader.postMessage(batch.files);
    }
  }

  /** The facts of these files, in their order; nothing for one that no reader read. */
  read(files: readonly FileAsked[]): Promise<readonly FileGiven[]> {
    if (files.length === 0 || this.busy.size + this.idle.length === 0) return Promise.resolve(files.map(() => null));
    return new Promise((give) => {
      this.waiting.push({ files, give });
      this.next();
    });
  }

  /** Ends them. */
  async close(): Promise<void> {
    const all = [...this.idle, ...this.busy.keys()];
    await Promise.all(all.map((reader) => reader.terminate()));
  }
}
