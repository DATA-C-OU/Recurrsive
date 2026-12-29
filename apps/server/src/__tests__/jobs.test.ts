/**
 * A job works beside the server, in a process of its own: it has as long and
 * as much memory as the server gives one, what it does to itself stays its
 * own, and it is given nothing it has no use for. Analyses run one after
 * another: a job that never ended (a repository made to cost the reader, or a
 * fault of the reader's) held every analysis behind it, and one that ran out
 * of memory took the server with it. Real processes, running files written
 * for the test.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { allowJobs, jobMemoryMb, memoryHere, runJob, stopJobs, surroundings } from '../jobs.js';
import { limitProblems } from '../config/limits.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

/** The working side as the server's jobs have it: built, since a job is a program of its own. */
const JOB = pathToFileURL(join(__dirname, '../../dist/job.js')).href;

let dir: string;
/** A job that does `work`, the body of an async function given `data` and `port`. */
const job = async (name: string, work: string): Promise<URL> => {
  const file = join(dir, `${name}.mjs`);
  await writeFile(file, `import { doJob } from ${JSON.stringify(JOB)};\ndoJob(async (data, port) => {\n${work}\n});\n`);
  return pathToFileURL(file);
};
const isRunning = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jobs-'));
  allowJobs();
});
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

describe('a job', () => {
  it('is given its data and ends with its result', async () => {
    await expect(runJob<number>(await job('sum', 'return data.n * 2;'), { n: 21 }, 'The sum')).resolves.toBe(42);
  });

  it('gives back what a message can hold and JSON cannot', async () => {
    const result = await runJob<{ at: Date; seen: Map<string, Set<number>> }>(await job('kinds', "return { at: new Date(0), seen: new Map([['a', new Set([1, 2])]]) };"), {}, 'The reading');
    expect(result).toEqual({ at: new Date(0), seen: new Map([['a', new Set([1, 2])]]) });
  });

  it('says why it failed', async () => {
    await expect(runJob(await job('failing', "throw new Error('the repository could not be read');"), {}, 'The analysis')).rejects.toThrow('the repository could not be read');
  });

  it('asks the server for what it needs, and is answered', async () => {
    const asking = await job('asking', "const heard = new Promise((resolve) => port.onAnswer(resolve));\nport.send({ type: 'lookup', of: 'left-pad' });\nreturn (await heard).says;");
    const answered = await runJob<string, { type: 'lookup'; of: string }, { says: string }>(asking, {}, 'The lookup', (message, answer) => answer({ says: `${message.of} is known` }));
    expect(answered).toBe('left-pad is known');
  });

  it('is stopped when it has run as long as a job may, and what waited on it is told why', async () => {
    let pid = 0;
    const endless = await job('endless', "port.send({ type: 'working', pid: process.pid });\nfor (;;) {}");
    await expect(runJob<never, { type: 'working'; pid: number }>(endless, {}, 'The analysis of a repository', (message) => { pid = message.pid; }, { ms: 2000 }))
      .rejects.toThrow(`The analysis of a repository was stopped after 2 s: longer than a job may run on this server (${PRODUCT.setting('MAX_JOB_MINUTES')}).`);
    expect(pid).toBeGreaterThan(0);
    // the process is ended, not left working behind the answer
    await waitWhile(() => isRunning(pid), 'the job runs');
  });

  it('that runs out of memory ends alone, and says how much it had', async () => {
    const hungry = await job('hungry', 'const held = [];\nfor (;;) held.push(Array.from({ length: 1000 }, (_, i) => ({ i })));');
    await expect(runJob(hungry, {}, 'The analysis', undefined, { memoryMb: 64 }))
      .rejects.toThrow(`The analysis needed more memory than a job may use on this server (64 MB, ${PRODUCT.setting('MAX_JOB_MEMORY_MB')}).`);
    // this process, the server's place, goes on
    await expect(runJob<number>(await job('after', 'return 1;'), {}, 'The next')).resolves.toBe(1);
  });

  it('whose process ends without a word is not waited for', async () => {
    await expect(runJob(await job('silent', 'process.exit(3);'), {}, 'The analysis')).rejects.toThrow('The analysis stopped before it finished (its process ended with code 3).');
  });

  it('is told none of the server\'s secrets, and what it needs to run', async () => {
    const told = await job('told', 'return process.env;');
    const kept = { ...process.env };
    // Under the names the server reads, and one it has never heard of
    Object.assign(process.env, { JWT_SECRET: 'a', DATABASE_URL: 'b', [PRODUCT.setting('LLM_API_KEY')]: 'c', SOMETHING_NEW: 'd' });
    try {
      const env = await runJob<NodeJS.ProcessEnv>(told, {}, 'The reading');
      expect(env['PATH']).toBe(process.env['PATH']);
      expect(Object.values(env)).not.toEqual(expect.arrayContaining(['a']));
      expect(Object.keys(env).filter((name) => ['JWT_SECRET', 'DATABASE_URL', PRODUCT.setting('LLM_API_KEY'), 'SOMETHING_NEW'].includes(name))).toEqual([]);
      expect(Object.keys(surroundings({ LC_ALL: 'C', Path: 'C:\\', SMTP_URL: 'smtp://user:word@host' }))).toEqual(['LC_ALL', 'Path']);
    } finally {
      for (const name of Object.keys(process.env)) if (!(name in kept)) delete process.env[name];
      Object.assign(process.env, kept);
    }
  });

  it('ends when the server it works for is gone', async () => {
    const waiting = await job('waiting', "port.send({ type: 'working' });\nawait new Promise((resolve) => setTimeout(resolve, 60_000));");
    const process = fork(fileURLToPath(waiting), [], { serialization: 'advanced' });
    process.send({ type: 'start', data: {} });
    await once(process, 'message');
    process.disconnect();
    await expect(once(process, 'exit')).resolves.toEqual([1, null]);
  });

  it('is stopped with the server, with the reason it is given, and none starts until they may', async () => {
    let started = false;
    const running = runJob(await job('long', "port.send({ type: 'working' });\nawait new Promise((resolve) => setTimeout(resolve, 60_000));"), {}, 'The analysis', () => { started = true; });
    const told = expect(running).rejects.toThrow('The server is closing');
    await waitWhile(() => !started, 'the job has not started');
    await stopJobs('The server is closing');
    await told;
    await expect(runJob(await job('late', 'return 1;'), {}, 'Another')).rejects.toThrow('The server is closing');
    allowJobs();
    await expect(runJob<number>(await job('again', 'return 1;'), {}, 'Another')).resolves.toBe(1);
  });

  it('leaves the server free to answer while it works', async () => {
    let ticks = 0;
    const clock = setInterval(() => { ticks++; }, 10);
    const busy = runJob(await job('busy', 'const until = Date.now() + 1000;\nwhile (Date.now() < until) {}'), {}, 'The analysis');
    await busy;
    clearInterval(clock);
    await wait(0);
    expect(ticks).toBeGreaterThan(20);
  });
});

describe('what a job may use', () => {
  it('is time in whole minutes, from one to as many as a timer holds', () => {
    expect(limitProblems({ [PRODUCT.setting('MAX_JOB_MINUTES')]: '45' })).toEqual([]);
    expect(limitProblems({ [PRODUCT.setting('MAX_JOB_MINUTES')]: '0' })).toEqual([`${PRODUCT.setting('MAX_JOB_MINUTES')} must be at least 1 (minutes an analysis may run); it is 0`]);
    // past about 24.8 days Node runs a timer at once: every job would be stopped as it started
    expect(limitProblems({ [PRODUCT.setting('MAX_JOB_MINUTES')]: '40000' })).toEqual([`${PRODUCT.setting('MAX_JOB_MINUTES')} must be at most 35000 (minutes an analysis may run); it is 40000`]);
  });

  it('is half of the machine\'s memory where nothing is said, and never less than a program gets on a small one', () => {
    expect(jobMemoryMb()).toBe(Math.max(2048, Math.floor(memoryHere() / 2 ** 20 / 2)));
    process.env[PRODUCT.setting('MAX_JOB_MEMORY_MB')] = '3000';
    try {
      expect(jobMemoryMb()).toBe(3000);
    } finally {
      delete process.env[PRODUCT.setting('MAX_JOB_MEMORY_MB')];
    }
  });
});
