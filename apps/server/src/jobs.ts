/**
 * Work the server has done beside it, in a process of its own: one job per
 * process, given its data when it starts and ending with one message, its
 * result or why it failed (or stopped by {@link stopJobs} when the server
 * closes, or when it has run as long as a job may). A server answers every
 * request on one thread, so CPU work (an analysis, the rules asked about a
 * fix) and a synchronous driver's batch of writes (a knowledge graph's)
 * belong here.
 *
 * A process and not a thread, for three reasons. What it uses of memory is
 * its own: a thread that ran out took the whole server with it, seen on
 * 2026-12-29 on a repository of 18,443 files. It reads code that is not
 * ours, and is given none of the server's secrets to read it with. And the
 * machine is told that answering comes before it.
 */

import { fork, type ChildProcess } from 'node:child_process';
import { constants, setPriority, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { counted, createLogger, plural } from '@recurrsive/core';
import { LIMITS, limit } from './config/limits.js';
import type { JobEnd, JobStart } from './job.js';

const logger = createLogger({ context: { component: 'server:jobs' } });

/** A job's entry module, built next to this one (`<name>.js`); run from the sources (the server's own tests), the build's. */
export function jobEntry(name: string): URL {
  return new URL(import.meta.url.endsWith('.ts') ? `../dist/${name}.js` : `./${name}.js`, import.meta.url);
}

const ended = <Result>(message: { type: string }): message is JobEnd<Result> => message.type === 'done' || message.type === 'failed';

/** The jobs that are running, each with what stops it. */
const running = new Set<(reason: string) => Promise<void>>();
/** Why no job starts, once jobs are stopped. */
let refusing: string | undefined;

/**
 * Stop every running job, and start none until {@link allowJobs}: a running
 * job's process is ended and what waits on it is told `reason`, so it can
 * record why; a job asked for afterwards is refused with the same reason.
 * For a server that is closing: a job left running, or started as it closes,
 * would end after the stores it reports to have closed. Resolves when every
 * process has ended.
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

/** What a program needs of its surroundings to run and to find git: the search path, its home and temporary directories, language and time zone, and how much to log. */
const NEEDED = new Set(['PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'TZ', 'NODE_ENV', 'LOG_LEVEL']);

/** What a job's process is told of the server's surroundings. By name what it needs, and not what it must not have: a secret under a name nobody thought of stays the server's. */
export const surroundings = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => NEEDED.has(name.toUpperCase()) || name.startsWith('LC_')));

/** The memory there is for this process and those it starts, in bytes: the container's, where it runs in one that has a limit. */
export function memoryHere(): number {
  const container = process.constrainedMemory();
  return container > 0 ? Math.min(container, totalmem()) : totalmem();
}

/** Half of the machine for one job, and never less than Node gives a program on a small one. */
export const jobMemoryMb = (): number => limit('maxJobMemoryMb') || Math.max(2048, Math.floor(memoryHere() / 2 ** 20 / 2));

/** What a job may use, where its caller knows better than the server's settings. */
export interface JobBudget {
  ms?: number;
  memoryMb?: number;
}

/** Why a process ended without its result. */
function whyGone(what: string, code: number | null, signal: NodeJS.Signals | null, memoryMb: number): string {
  // V8 ends a program that is out of memory by aborting; the system, by killing it
  if (signal === 'SIGABRT' || code === 134) return `${what} needed more memory than a job may use on this server (${counted(memoryMb)} MB, ${LIMITS.maxJobMemoryMb.env}).`;
  if (signal === 'SIGKILL') return `${what} was ended by the system before it finished, as happens when the machine runs out of memory (a job may use ${counted(memoryMb)} MB here, ${LIMITS.maxJobMemoryMb.env}).`;
  return `${what} stopped before it finished (its process ended with ${signal ?? `code ${code}`}).`;
}

/**
 * Run the job at `entry` with `data` and resolve with its result. A message
 * other than its end is handed to `onMessage` with what answers the job; an
 * error, or the process ending without a result, rejects, saying `what`
 * stopped and why.
 *
 * A job has as long as the server gives one (RECURRSIVE_MAX_JOB_MINUTES,
 * default 30) and as much memory (RECURRSIVE_MAX_JOB_MEMORY_MB, default half
 * of the machine's); a caller that knows better says so in `budget`. Past
 * its time it is ended and rejects, saying so. Analyses run one after
 * another, so a job that never ended (a repository made to cost the reader,
 * or a fault of the reader's) held every analysis behind it.
 */
export function runJob<Result, Message extends { type: string } = never, Answer = never>(
  entry: URL,
  data: unknown,
  what: string,
  onMessage?: (message: Message, answer: (reply: Answer) => void) => void,
  { ms = limit('maxJobMinutes') * 60_000, memoryMb = jobMemoryMb() }: JobBudget = {},
): Promise<Result> {
  if (refusing !== undefined) return Promise.reject(new Error(refusing));
  return new Promise<Result>((resolve, reject) => {
    const job: ChildProcess = fork(fileURLToPath(entry), [], { serialization: 'advanced', execArgv: [`--max-old-space-size=${memoryMb}`], env: surroundings() });
    const gone = new Promise<void>((over) => job.once('close', () => over()));
    let settled = false;
    const settle = (finish: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(outOfTime);
      finish();
    };
    const stop = async (reason: string): Promise<void> => {
      settle(() => reject(new Error(reason)));
      job.kill('SIGKILL');
      await gone;
    };
    const outOfTime = setTimeout(() => {
      void stop(`${what} was stopped after ${spoken(ms)}: longer than a job may run on this server (${LIMITS.maxJobMinutes.env}).`);
    }, ms);
    const say = (message: unknown): void => {
      // One that has ended hears nothing: what ended it is told by its end
      if (job.connected) job.send(message as object, (err) => { if (err) logger.debug(`${what}: ${err.message}`); });
    };
    running.add(stop);
    job.on('message', (message: Message | JobEnd<Result>) => {
      if (!ended<Result>(message)) return onMessage?.(message, say);
      if (message.type === 'done') settle(() => resolve(message.result));
      else settle(() => reject(new Error(message.message)));
    });
    job.on('error', (err) => settle(() => reject(new Error(`${what} could not be started: ${err.message}`))));
    job.on('close', (code, signal) => {
      running.delete(stop);
      settle(() => reject(new Error(whyGone(what, code, signal, memoryMb))));
    });
    if (job.pid !== undefined) {
      try {
        setPriority(job.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch (err) {
        logger.debug(`${what} runs with the server's own priority: ${String(err)}`); // not every system lets a process say it
      }
    }
    say({ type: 'start', data } satisfies JobStart<unknown>);
  });
}
