/**
 * A job on a worker thread has as long as the server gives one. Analyses run
 * one after another: a job that never ended (a repository made to cost the
 * reader, or a fault of the reader's) held every analysis behind it, with
 * nothing to end it but a restart. Real worker threads, running files written
 * for the test.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { allowJobs, runOnWorker } from '../worker-job.js';
import { limitProblems } from '../config/limits.js';

let dir: string;
const entry = async (name: string, code: string): Promise<URL> => {
  const file = join(dir, name);
  await writeFile(file, code);
  return pathToFileURL(file);
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-worker-job-'));
  allowJobs();
});
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

describe('a job on a worker thread', () => {
  it('is stopped when it has run as long as a job may, and what waited on it is told why', async () => {
    // works without end, and says so every 20 ms
    const endless = await entry('endless.mjs', "import { parentPort } from 'node:worker_threads';\nsetInterval(() => parentPort.postMessage({ type: 'working' }), 20);\n");
    let heard = 0;
    await expect(runOnWorker(endless, {}, 'The analysis of a repository', () => { heard++; }, 1000))
      .rejects.toThrow('The analysis of a repository was stopped after 1 s: longer than a job may run on this server (RECURRSIVE_MAX_JOB_MINUTES).');
    expect(heard).toBeGreaterThan(0);
    // the thread is ended, not left working behind the answer
    await wait(200);
    const then = heard;
    await wait(300);
    expect(heard).toBe(then);
  });

  it('ends with its result when it ends in time, and is given its data', async () => {
    const quick = await entry('quick.mjs', "import { parentPort, workerData } from 'node:worker_threads';\nparentPort.postMessage({ type: 'done', result: workerData.n * 2 });\n");
    await expect(runOnWorker<number>(quick, { n: 21 }, 'The sum', undefined, 5000)).resolves.toBe(42);
  });

  it('says why it failed when it fails before its time is up', async () => {
    const failing = await entry('failing.mjs', "import { parentPort } from 'node:worker_threads';\nparentPort.postMessage({ type: 'failed', message: 'the repository could not be read' });\n");
    await expect(runOnWorker(failing, {}, 'The analysis', undefined, 5000)).rejects.toThrow('the repository could not be read');
  });
});

describe('how long a job may run', () => {
  it('is a whole number of minutes, from one to as many as a timer holds', () => {
    expect(limitProblems({ RECURRSIVE_MAX_JOB_MINUTES: '45' })).toEqual([]);
    expect(limitProblems({ RECURRSIVE_MAX_JOB_MINUTES: '0' })).toEqual(['RECURRSIVE_MAX_JOB_MINUTES must be at least 1 (minutes an analysis or a snapshot import may run); it is 0']);
    // past about 24.8 days Node runs a timer at once: every job would be stopped as it started
    expect(limitProblems({ RECURRSIVE_MAX_JOB_MINUTES: '40000' })).toEqual(['RECURRSIVE_MAX_JOB_MINUTES must be at most 35000 (minutes an analysis or a snapshot import may run); it is 40000']);
  });
});
