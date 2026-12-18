/**
 * Work that would hold the server's thread, run on a worker thread of its
 * own: one job per worker, given its data when it starts and ending with one
 * message, its result or why it failed. A server answers every request on
 * one thread; CPU work (an analysis) and a synchronous driver's batch of
 * writes (a knowledge graph's, through better-sqlite3) belong here, so the
 * server keeps answering while they run.
 */

import { Worker } from 'node:worker_threads';

/** How a job's worker ends: with its result, or with why it failed. */
export type JobEnd<Result> = { type: 'done'; result: Result } | { type: 'failed'; message: string };

/** A worker's entry module, built next to this one (`<name>.js`); run from the sources (the server's own tests), the build's. */
export function workerEntry(name: string): URL {
  return new URL(import.meta.url.endsWith('.ts') ? `../dist/${name}.js` : `./${name}.js`, import.meta.url);
}

const ended = <Result>(message: { type: string }): message is JobEnd<Result> => message.type === 'done' || message.type === 'failed';

/**
 * Run the worker at `entry` with `data` and resolve with its result. A
 * message other than its end is handed to `onMessage` with the worker (to
 * answer what the job asks of this thread); an error, or the thread ending
 * without a result, rejects, saying `what` stopped.
 */
export function runOnWorker<Result, Message extends { type: string } = never>(
  entry: URL,
  data: unknown,
  what: string,
  onMessage?: (message: Message, worker: Worker) => void,
): Promise<Result> {
  return new Promise<Result>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: data });
    let settled = false;
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      finish();
    };
    worker.on('message', (message: Message | JobEnd<Result>) => {
      if (!ended<Result>(message)) return onMessage?.(message, worker);
      if (message.type === 'done') settle(() => resolve(message.result));
      else settle(() => reject(new Error(message.message)));
    });
    worker.on('error', (err) => settle(() => reject(err)));
    worker.on('exit', (code) => settle(() => reject(new Error(`${what} stopped before it finished (its thread exited with code ${code}).`))));
  });
}
