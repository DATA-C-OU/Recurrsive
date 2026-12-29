/**
 * What waits for its turn outlives the server it waits in: the next one asks
 * for it again, in the order it was asked for, after the analysis the closing
 * server stopped. A schedule's is not: its next time asks for it. A push that
 * waited says so. On the real store, engine and file system.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git host that never answers listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { ProjectStates, WAITING_ANALYSES } from '../project-states.js';
import { analysedPathOfProject, type ProjectRecord } from '../project-records.js';
import { closeQueuedDeliveries, recordDelivery } from '../push-hook.js';
import { store } from '../store.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
let app: FastifyInstance;
let base = '';
let hanging: Server;
const sockets = new Set<Socket>();
/** Whether the git host that never answers closes each connection instead: one opened after the others were closed would wait for ever. */
let refuses = false;

/** The analysis being fetched gives up, as one whose host went away does. */
async function gitHostGone(until: () => Promise<unknown>): Promise<void> {
  refuses = true;
  for (const s of sockets) s.destroy();
  await until();
  refuses = false;
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'asked-again-'));
  for (const name of ['one', 'two', 'scheduled']) await cp(FIXTURE, join(base, name), { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  hanging = createHttpServer(() => undefined);
  hanging.on('connection', (s) => (refuses ? s.destroy() : sockets.add(s)));
  await new Promise<void>((r) => hanging.listen(0, '127.0.0.1', r));
});

afterAll(async () => {
  await app.close();
  await rm(base, { recursive: true, force: true });
});

const waitingFor = async (): Promise<string[]> => (await store.all<{ at: number; name: string }>(WAITING_ANALYSES)).sort((a, b) => a.at - b.at).map((w) => w.name);

describe('an analysis that waits when its server stops', () => {
  it('is asked for again by the next one, in order; a schedule\'s waits for its next time', async () => {
    const before = new ProjectStates();
    // One analysis has the turn for as long as its git host does not answer; three wait behind it
    const stuck = before.start({ gitUrl: `http://127.0.0.1:${(hanging.address() as AddressInfo).port}/stuck.git`, trigger: 'manual' }).catch(() => undefined);
    await waitWhile(() => !before.runningAnalysis(), 'the first to have its turn');
    await before.ask({ path: join(base, 'one'), trigger: 'manual' });
    const left = [before.start({ path: join(base, 'scheduled'), trigger: 'schedule' }), before.start({ path: join(base, 'two'), trigger: 'push' })].map((p) => p.catch((err: { code?: string }) => err.code));
    await waitWhile(async () => (await waitingFor()).length < 2, 'both to be recorded as waiting');
    expect(await waitingFor()).toEqual(['one', 'two']);

    // The server closes: nothing that waits starts, and what ran is asked for again first
    await before.stopTaking();
    await gitHostGone(() => stuck);
    expect(await Promise.all(left)).toEqual(['SERVER_STOPPING', 'SERVER_STOPPING']);
    expect(await waitingFor()).toEqual(['stuck', 'one', 'two']);

    // The next one stops too, while the first of them is still being fetched: the others already stand in line again
    const between = new ProjectStates();
    expect((await between.askAgain(() => false)).size).toBe(3);
    await waitWhile(async () => !between.runningAnalysis() || (await waitingFor()).length < 2, 'the first to be fetched again');
    expect(await waitingFor()).toEqual(['one', 'two']);
    await between.stopTaking();
    await gitHostGone(() => waitWhile(() => between.runningAnalysis() !== null, 'the first to give up its turn'));
    hanging.close();
    expect(await waitingFor()).toEqual(['stuck', 'one', 'two']);

    const after = new ProjectStates();
    // Still running elsewhere, as during a rollout: left to the server that has them
    expect((await after.askAgain(() => true)).size).toBe(0);
    expect(await waitingFor()).toEqual(['stuck', 'one', 'two']);
    const asked = await after.askAgain(() => false);
    expect(asked.size).toBe(3);
    const analyzed = async (name: string) => (await store.all<ProjectRecord>('projects')).find((p) => p.repository === join(base, name))?.lastAnalysis ?? null;
    await waitWhile(async () => (await analyzed('two')) === null, 'the last of them to be analyzed');
    expect(await analyzed('one')).not.toBeNull();
    expect((await analyzed('one'))! < (await analyzed('two'))!).toBe(true);
    expect(await analyzed('scheduled')).toBeNull();
    expect(await waitingFor()).toEqual([]);

    // The push that asked for "two" says what became of it; one whose project was not asked for again was interrupted
    const two = (await store.all<ProjectRecord>('projects')).find((p) => p.repository === join(base, 'two'))!;
    expect(asked.has(analysedPathOfProject(two))).toBe(true);
    const push = (id: string, project: { id: string; name: string }) => recordDelivery({ id, at: new Date().toISOString(), event: 'push', repository: 'org/two', ref: 'refs/heads/main', result: 'queued', message: 'queued', projects: [project] });
    await push('waited', { id: two.id, name: two.name });
    await push('lost', { id: 'another', name: 'another' });
    expect(await closeQueuedDeliveries('Interrupted.', () => false, new Set([two.id]))).toBe(2);
    expect(await store.get('push_deliveries', 'waited')).toMatchObject({ result: 'already_queued', message: 'The server restarted; the analysis of two was asked for again and includes this push.' });
    expect(await store.get('push_deliveries', 'lost')).toMatchObject({ result: 'failed', message: 'Interrupted.' });
    await after.closeAll();
  }, 120_000);
});
