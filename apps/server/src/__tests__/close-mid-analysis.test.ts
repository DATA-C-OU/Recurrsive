/**
 * A server that closes while an analysis runs (a deploy, a restart) stops it
 * and lets it record how it ended before its stores close. Before, the
 * analysis's worker ran on: when it finished, the analysis wrote its graph
 * and its history to a graph and a store already closed ("Cannot read
 * properties of null (reading 'syncSnapshot')", "The database connection is
 * not open", in the dashboard's contract test on every run), and the record
 * of the running analysis stayed for the next boot to close.
 */

import { describe, it, expect, afterAll, vi } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from '../index.js';
import { projects, RUNNING_ANALYSES, WAITING_ANALYSES } from '../project-states.js';
import { analysedPathOf } from '../project-records.js';
import { store } from '../store.js';
import { STOPPED } from '../boot-recovery.js';
import { inBackground } from '../background.js';
import type { AnalysisHistoryEntry } from '../state.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
let base = '';

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('a server that closes while an analysis runs', () => {
  it('stops it, records it as interrupted before its store closes, and writes nothing after', async () => {
    base = await mkdtemp(join(tmpdir(), 'close-'));
    const dir = join(base, 'app');
    await cp(FIXTURE, dir, { recursive: true });
    process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
    const app = await createServer({ logger: false, rateLimitMax: 0 });
    // What the store holds once the server has wound down, read just before it closes (onClose hooks run last-added first)
    let atClose: { history: AnalysisHistoryEntry[] | null; running: unknown[]; waiting: unknown[] } | undefined;
    const analysedPath = analysedPathOf(dir);
    app.addHook('onClose', async () => {
      atClose = { history: await store.get<AnalysisHistoryEntry[]>('analysis_history', analysedPath), running: await store.all(RUNNING_ANALYSES), waiting: await store.all(WAITING_ANALYSES) };
    });
    await app.ready();
    const admin = { authorization: `Bearer ${(await signIn('admin', 'close-admin')).token}` };

    const logged: string[] = [];
    const keep = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
    const spies = [vi.spyOn(console, 'error').mockImplementation(keep), vi.spyOn(console, 'warn').mockImplementation(keep), vi.spyOn(console, 'log').mockImplementation(keep)];
    try {
      const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir } });
      expect(started.statusCode, started.body).toBe(202);
      expect(projects.runningAnalysis()).toMatchObject({ name: 'app', trigger: 'manual' });
      await app.close();
      // Anything the analysis still had to do would have happened by now
      await new Promise((r) => setTimeout(r, 1_500));
    } finally {
      for (const spy of spies) spy.mockRestore();
    }

    expect(atClose?.history?.at(-1)).toMatchObject({ status: 'error', error: STOPPED });
    expect(atClose?.running).toEqual([]);
    // Nothing of its own stopped it: it is asked for again when the server is back, before anything that waited
    expect(atClose?.waiting).toEqual([expect.objectContaining({ request: { path: dir, trigger: 'manual' }, analysedPath, at: 0 })]);
    expect(projects.runningAnalysis()).toBeNull();
    expect(logged.filter((line) => /not open|syncSnapshot|of null/.test(line))).toEqual([]);
  }, 60_000);
});

describe('background work', () => {
  it('is waited for, and a failure is logged with what it was, never thrown', async () => {
    const { settleBackground } = await import('../background.js');
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(' ')); });
    try {
      let finished = false;
      void inBackground('A slow job', async () => { await new Promise((r) => setTimeout(r, 200)); finished = true; });
      await expect(inBackground('A failing job', async () => { throw new Error('it broke'); })).resolves.toBeUndefined();
      expect(await settleBackground(5_000)).toBe(0);
      expect(finished).toBe(true);
      // What does not end in time is counted, not waited for
      void inBackground('A job that never ends', () => new Promise(() => undefined));
      expect(await settleBackground(100)).toBe(1);
    } finally {
      spy.mockRestore();
    }
    expect(errors.some((line) => line.includes('A failing job failed: it broke'))).toBe(true);
  });
});
