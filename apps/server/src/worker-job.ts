/**
 * Work that would hold the server's thread, run on a worker thread of its
 * own: one job per worker, given its data when it starts and ending with one
 * message, its result or why it failed (or stopped by {@link stopJobs} when
 * the server closes, or when it has run as long as a job may). A server
 * answers every request on one thread; CPU work
 * (an analysis) and a synchronous driver's batch of writes (a knowledge
 * graph's, through better-sqlite3) belong here, so the server keeps
 * answering while they run.
 */

import { Worker } from 'node:worker_threads';
import { plural } from '@recurrsive/core';
import { LIMITS, limit } from './config/limits.js';

/** How a job's worker ends: with its result, or with why it failed. */
export type JobEnd<Result> = { type: 'done'; result: Result } | { type: 'failed'; message: string };

/** A worker's entry module, built next to this one (`<name>.js`); run from the sources (the server's own tests), the build's. */
export function workerEntry(name: string): URL {
  return new URL(import.meta.url.endsWith('.ts') ? `../dist/${name}.js` : `./${name}.js`, import.meta.url);
}

const ended = <Result>(message: { type: string }): message is JobEnd<Result> => message.type === 'done' || message.type === 'failed';

/** The jobs whose workers are running, each with what stops it. */
const running = new Set<(reason: string) => Promise<void>>();
/** Why no job starts, once jobs are stopped. */
let refusing: string | undefined;

/**
 * Stop every running job, and start none until {@link allowJobs}: a running
 * job's worker is terminated and what waits on it is told `reason`, so it
 * ends now and can record why; a job asked for afterwards is refused with the
 * same reason. For a server that is closing: a job left running, or started
 * as it closes, would end after the stores it reports to have closed.
 * Resolves when every worker has exited.
 */
export async function stopJobs(reason: string): Promise<void> {
  refusing = reason;
  await Promise.all([...running].map((stop) => stop(reason)));
}

/** Jobs start again (a server starting in a process where another closed). */
export function allowJobs(): void {
  refusing = undefined;
}

/** How long a job ran, as a person says it. */
const spoken = (ms: number): string => (ms >= 60_000 ? plural(Math.round(ms / 60_000), 'minute') : `${Math.round(ms / 1000)} s`);

/**
 * Run the worker at `entry` with `data` and resolve with its result. A
 * message other than its end is handed to `onMessage` with the worker (to
 * answer what the job asks of this thread); an error, or the thread ending
 * without a result, rejects, saying `what` stopped.
 *
 * A job has as long as the server gives one (RECURRSIVE_MAX_JOB_MINUTES,
 * default 30; `budgetMs` for a caller that knows better): past it the
 * worker is terminated and the job rejects, saying so. Analyses run one
 * after another, so a job that never ended (a repository made to cost the
 * reader, or a fault of the reader's) held every analysis behind it.
 */
export function runOnWorker<Result, Message extends { type: string } = never>(
  entry: URL,
  data: unknown,
  what: string,
  onMessage?: (message: Message, worker: Worker) => void,
  budgetMs: number = limit('maxJobMinutes') * 60_000,
): Promise<Result> {
  if (refusing !== undefined) return Promise.reject(new Error(refusing));
  return new Promise<Result>((resolve, reject) => {
    const worker = new Worker(entry, { workerData: data });
    let settled = false;
    const stop = async (reason: string): Promise<void> => {
      settle(() => reject(new Error(reason)));
      await worker.terminate();
    };
    const outOfTime = setTimeout(() => {
      void stop(`${what} was stopped after ${spoken(budgetMs)}: longer than a job may run on this server (${LIMITS.maxJobMinutes.env}).`);
    }, budgetMs);
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(outOfTime);
      running.delete(stop);
      finish();
    };
    running.add(stop);
    worker.on('message', (message: Message | JobEnd<Result>) => {
      if (!ended<Result>(message)) return onMessage?.(message, worker);
      if (message.type === 'done') settle(() => resolve(message.result));
      else settle(() => reject(new Error(message.message)));
    });
    worker.on('error', (err) => settle(() => reject(err)));
    worker.on('exit', (code) => settle(() => reject(new Error(`${what} stopped before it finished (its thread exited with code ${code}).`))));
  });
}
