/**
 * Operations found by the server review of 2026-12-06, on the real server,
 * store, file system and a real git server: what a restart interrupted is
 * closed as interrupted (never "running" for ever) and stale clones go; a
 * failed clone leaves nothing behind; batch IDs never repeat; schedules run
 * at most every 15 minutes and are capped; only an admin deletes a project.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, utimes, access, rm } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';

const cloneDir = vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
  const dir = `${process.env['TMPDIR'] ?? '/tmp'}/recurrsive-ops-clones-${process.pid}`;
  process.env['RECURRSIVE_CLONE_DIR'] = dir;
  return dir;
});

import { createServer } from '../index.js';
import { store } from '../store.js';
import { cloneRepository } from '../checkout.js';
import { analysedPathOf } from '../project-records.js';
import { recoverAfterRestart, INTERRUPTED } from '../boot-recovery.js';
import { MAX_SCHEDULES } from '../routes/scheduling.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

let app: FastifyInstance;
let git: GitServer;
const admin = { authorization: `Bearer ${(await signIn('admin', 'ops-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'ops-analyst')).token}` };
const exists = (p: string) => access(p).then(() => true, () => false);

beforeAll(async () => {
  git = await startGitServer({ 'README.md': '# ops\n' });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await git.close();
  await rm(cloneDir, { recursive: true, force: true });
});

describe('after a restart', () => {
  it('closes runs and batches the restart interrupted, and removes stale clones only', async () => {
    await store.set('schedule_runs', 'run-int', { id: 'run-int', scheduleId: 's', project: { id: 'p', name: 'app' }, reanalyzed: false, status: 'generating', format: 'html', completedAt: null, error: null, files: [] });
    await store.set('schedule_runs', 'run-done', { id: 'run-done', scheduleId: 's', project: { id: 'p', name: 'app' }, reanalyzed: false, status: 'completed', format: 'html', completedAt: '2026-12-01T00:00:00.000Z', error: null, files: [] });
    await store.set('batches', 'batch-int', {
      batch_id: 'batch-int', status: 'running', created_at: '2026-12-01T00:00:00.000Z', completed_at: null,
      projects: [
        { target: '/a', status: 'completed', started_at: null, completed_at: '2026-12-01T00:01:00.000Z' },
        { target: '/b', status: 'running', started_at: null, completed_at: null },
        { target: '/c', status: 'pending', started_at: null, completed_at: null },
      ],
    });
    const stale = join(cloneDir, 'stale0000000');
    const fresh = join(cloneDir, 'fresh0000000');
    await mkdir(stale, { recursive: true });
    await mkdir(fresh, { recursive: true });
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000);
    await utimes(stale, twoHoursAgo, twoHoursAgo);

    // An analysis and a history kept twice, under the analyzed path and under the project's ID: the second copies go,
    // that of a project deleted since too
    await store.set('projects', 'proj-dup', { id: 'proj-dup', name: 'dup', repository: '/tmp/dup' });
    await store.set('analysis_cache', 'proj-dup', { findings: [] });
    await store.set('analysis_cache', '/tmp/dup-analyzed', { findings: [] });
    for (const key of ['proj-dup', 'proj-deleted', '/tmp/dup-analyzed']) await store.set('analysis_history', key, []);
    // An outcome as it was kept when every project's were in one list
    await store.append('outcomes', { project: '/tmp/dup-analyzed', opportunityId: 'o', ruleId: 'r', kind: 'validated', before: 1, after: 0, at: '2026-12-01T00:00:00.000Z' });

    const report = await recoverAfterRestart();
    expect(report).toMatchObject({ scheduleRuns: 1, batches: 1, clones: 1, duplicateCaches: 3 });
    expect(await store.has('analysis_cache', 'proj-dup')).toBe(false);
    expect(await store.has('analysis_cache', '/tmp/dup-analyzed')).toBe(true);
    await store.delete('projects', 'proj-dup');
    const history = (await store.entries('analysis_history')).map(([key]) => key);
    expect(history).toContain('/tmp/dup-analyzed');
    expect(history.filter((key) => key.startsWith('proj-'))).toEqual([]);
    expect(await store.entries('outcomes')).toEqual([['/tmp/dup-analyzed', [{ opportunityId: 'o', ruleId: 'r', kind: 'validated', before: 1, after: 0, at: '2026-12-01T00:00:00.000Z' }]]]);
    for (const table of ['analysis_cache', 'analysis_history', 'outcomes']) await store.delete(table, '/tmp/dup-analyzed');
    expect(await store.get('schedule_runs', 'run-int')).toMatchObject({ status: 'failed', error: INTERRUPTED });
    expect(await store.get('schedule_runs', 'run-done')).toMatchObject({ status: 'completed' });
    const batch = await store.get<{ status: string; projects: Array<{ status: string; error?: string }> }>('batches', 'batch-int');
    expect(batch?.status).toBe('partial');
    expect(batch?.projects.map((p) => p.status)).toEqual(['completed', 'failed', 'failed']);
    expect(batch?.projects[2]?.error).toBe(INTERRUPTED);
    expect(await exists(stale)).toBe(false);
    expect(await exists(fresh)).toBe(true); // may be another process's clone in progress
    // nothing left to close the second time
    expect(await recoverAfterRestart()).toMatchObject({ scheduleRuns: 0, batches: 0, duplicateCaches: 0 });
  });
});

describe('an analysis a restart interrupts', () => {
  it('is recorded while it runs, and the record is cleared when it ends', async () => {
    // A clone that hangs holds the analysis in its turn for as long as the test needs
    const sockets = new Set<Socket>();
    const hanging = createHttpServer(() => undefined);
    hanging.on('connection', (s) => sockets.add(s));
    await new Promise<void>((r) => hanging.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(hanging.address() as AddressInfo).port}/stuck.git`;
    const { projects, RUNNING_ANALYSES } = await import('../project-states.js');
    const running = projects.start({ gitUrl: url, trigger: 'schedule' });
    await waitWhile(() => !projects.runningAnalysis(), '!projects.runningAnalysis()');
    expect(await store.get(RUNNING_ANALYSES, analysedPathOf(url))).toMatchObject({ analysedPath: analysedPathOf(url), trigger: 'schedule', includeReasoning: false });
    for (const s of sockets) s.destroy();
    hanging.close();
    await expect(running).rejects.toMatchObject({ statusCode: 422 });
    expect(await store.has(RUNNING_ANALYSES, analysedPathOf(url))).toBe(false);
  });

  it('is closed in its project\'s history at the next boot, with push deliveries still queued; ended sessions are pruned', async () => {
    const { RUNNING_ANALYSES } = await import('../project-states.js');
    const { recordDelivery } = await import('../push-hook.js');
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const earlier = { id: 'run-earlier', startedAt: '2026-12-01T00:00:00.000Z', completedAt: '2026-12-01T00:01:00.000Z', durationMs: 60_000, includeReasoning: false, status: 'success', error: null, findingCount: 3, opportunityCount: 2 };
    await store.set('analysis_history', '/srv/interrupted', [earlier]);
    await store.set(RUNNING_ANALYSES, '/srv/interrupted', { analysedPath: '/srv/interrupted', name: 'interrupted', trigger: 'push', startedAt: tenMinutesAgo, includeReasoning: true });
    // A run that was recorded just before the process stopped is not recorded twice
    const recorded = { ...earlier, id: 'run-recorded', startedAt: new Date(Date.now() - 60_000).toISOString() };
    await store.set('analysis_history', '/srv/recorded', [recorded]);
    await store.set(RUNNING_ANALYSES, '/srv/recorded', { analysedPath: '/srv/recorded', name: 'recorded', trigger: 'manual', startedAt: new Date(Date.now() - 120_000).toISOString(), includeReasoning: false });
    const { newProjectRecord } = await import('../project-records.js');
    const records = ['/srv/interrupted', '/srv/recorded'].map((repository) => newProjectRecord({ name: repository.slice(5), repository }));
    for (const r of records) await store.set('projects', r.id, r);
    // A first analysis of a repository stopped mid-clone, before its project was recorded: nothing is written for it
    const firstClone = analysedPathOf('https://git.example.com/org/new.git', null);
    await store.set(RUNNING_ANALYSES, firstClone, { analysedPath: firstClone, name: 'new', trigger: 'manual', startedAt: tenMinutesAgo, includeReasoning: false });
    const delivery = { at: tenMinutesAgo, event: 'push', repository: 'org/app', ref: 'refs/heads/main', message: 'Analysis of app queued.', projects: [{ id: 'p', name: 'app' }] };
    await recordDelivery({ ...delivery, id: 'delivery-queued', result: 'queued' });
    await recordDelivery({ ...delivery, id: 'delivery-done', result: 'analyzed', message: 'Analyzed app.' });
    const day = 86_400_000;
    const session = (id: string, fields: Record<string, string>) => store.set('auth_sessions', id, {
      id, userId: 'u', role: 'viewer', createdAt: tenMinutesAgo, lastSeenAt: tenMinutesAgo, expiresAt: new Date(Date.now() + day).toISOString(), ip: 'x', userAgent: 'x', method: 'password', ...fields,
    });
    await session('s-live', {});
    await session('s-revoked-now', { revokedAt: new Date(Date.now() - 3_600_000).toISOString() });
    await session('s-revoked-old', { revokedAt: new Date(Date.now() - 2 * day).toISOString() });
    await session('s-expired-old', { expiresAt: new Date(Date.now() - 2 * day).toISOString() });

    const report = await recoverAfterRestart();
    expect(report).toMatchObject({ analyses: 1, deliveries: 1, sessions: 2 });

    const history = await store.get<Array<{ id: string; status: string; error: string | null; startedAt: string; includeReasoning: boolean }>>('analysis_history', '/srv/interrupted');
    expect(history).toHaveLength(2);
    expect(history![1]).toMatchObject({ status: 'error', error: INTERRUPTED, startedAt: tenMinutesAgo, includeReasoning: true, findingCount: 0 });
    expect(await store.get<unknown[]>('analysis_history', '/srv/recorded')).toHaveLength(1);
    expect(await store.has(RUNNING_ANALYSES, '/srv/interrupted')).toBe(false);
    expect(await store.has(RUNNING_ANALYSES, '/srv/recorded')).toBe(false);
    expect(await store.has('analysis_history', firstClone)).toBe(false);
    expect(await store.has(RUNNING_ANALYSES, firstClone)).toBe(false);
    expect(await store.get('push_deliveries', 'delivery-queued')).toMatchObject({ result: 'failed', message: INTERRUPTED });
    expect(await store.get('push_deliveries', 'delivery-done')).toMatchObject({ result: 'analyzed' });
    expect((await store.all<{ id: string }>('auth_sessions')).map((s) => s.id).sort()).toEqual(expect.arrayContaining(['s-live', 's-revoked-now']));
    expect(await store.has('auth_sessions', 's-revoked-old')).toBe(false);
    expect(await store.has('auth_sessions', 's-expired-old')).toBe(false);
    // nothing left to close the second time
    expect(await recoverAfterRestart()).toMatchObject({ analyses: 0, deliveries: 0, sessions: 0 });
    for (const key of ['/srv/interrupted', '/srv/recorded']) await store.delete('analysis_history', key);
    for (const r of records) await store.delete('projects', r.id);
  });
});

describe('a project whose analyses all failed', () => {
  // In production (2026-12-19) a first analysis stopped by a restart was recorded in its project's history, and the
  // history answered empty: a project's state opened only once an analysis of it had finished
  it('shows them in its history, read by a process that did not run them', async () => {
    const { newProjectRecord } = await import('../project-records.js');
    const { RUNNING_ANALYSES } = await import('../project-states.js');
    const record = newProjectRecord({ name: 'never-finished', repository: '/srv/never-finished' });
    await store.set('projects', record.id, record);
    await store.set(RUNNING_ANALYSES, '/srv/never-finished', { analysedPath: '/srv/never-finished', name: 'never-finished', trigger: 'manual', startedAt: new Date(Date.now() - 60_000).toISOString(), includeReasoning: false });
    expect(await recoverAfterRestart()).toMatchObject({ analyses: 1 });
    expect(await store.has('analysis_cache', '/srv/never-finished')).toBe(false);
    const history = await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${record.id}`, headers: admin });
    expect(history.statusCode, history.body).toBe(200);
    expect(history.json()).toMatchObject({ total: 1, data: [{ status: 'error', error: INTERRUPTED }] });
    // A project nothing was recorded of reads as never analyzed
    const fresh = newProjectRecord({ name: 'never-analyzed', repository: '/srv/never-analyzed' });
    await store.set('projects', fresh.id, fresh);
    expect((await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${fresh.id}`, headers: admin })).json()).toMatchObject({ total: 0, data: [] });
    for (const id of [record.id, fresh.id]) expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBe(204);
  });
});

describe('a failed clone', () => {
  it('leaves nothing behind', async () => {
    const missing = git.url.replace(/app\.git$/, 'missing.git');
    await expect(cloneRepository(missing)).rejects.toThrow();
    expect(await exists(analysedPathOf(missing))).toBe(false);
  });
});

describe('batches', () => {
  it('get IDs that never repeat', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ops-batch-'));
    const ids = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/batch/analyze', headers: admin, payload: { projects: [dir] } });
      expect(res.statusCode, res.body).toBe(202);
      ids.add(res.json().data.batch_id as string);
    }
    expect(ids.size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^batch_[0-9a-f-]{36}$/);
  });
});

describe('schedules', () => {
  let projectId = '';
  beforeAll(async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'ops-schedules', repository: git.url, branch: 'schedules' } });
    expect(created.statusCode, created.body).toBe(201);
    projectId = created.json().data.id as string;
  });
  afterAll(async () => {
    await app.inject({ method: 'DELETE', url: `/api/v1/projects/${projectId}`, headers: admin });
  });

  it('run at most every 15 minutes', async () => {
    for (const expression of ['* * * * *', '*/5 * * * *', '0,5 * * * *']) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: 'too often', schedule: expression, projectId, reanalyze: false } });
      expect(res.statusCode, expression).toBe(400);
      expect(res.json().message).toMatch(/more often than every 15 minutes/);
    }
    const ok = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: 'quarter', schedule: '*/15 * * * *', projectId, reanalyze: false } });
    expect(ok.statusCode, ok.body).toBe(201);
  });

  it('are capped', async () => {
    const existing = await store.count('schedules');
    for (let i = existing; i < MAX_SCHEDULES; i++) {
      expect((await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: `s${i}`, schedule: '0 3 * * *', projectId, reanalyze: false } })).statusCode).toBe(201);
    }
    const over = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: 'one more', schedule: '0 3 * * *', projectId, reanalyze: false } });
    expect(over.statusCode).toBe(409);
    expect(over.json().message).toMatch(/delete one first/);
    for (const [id] of await store.entries('schedules')) await app.inject({ method: 'DELETE', url: `/api/v1/schedules/${id}`, headers: admin });
  });
});

describe('deleting a project', () => {
  it('takes its schedules and their reports with it', async () => {
    const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, branch: 'main', include_reasoning: false } });
    expect(started.statusCode, started.body).toBe(202);
    const projectId = started.json().project.id as string;
    const { projects } = await import('../project-states.js');
    await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');

    const schedule = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: 'weekly', schedule: '0 6 * * 1', projectId, reanalyze: false } });
    expect(schedule.statusCode, schedule.body).toBe(201);
    const scheduleId = schedule.json().data.id as string;
    const run = await app.inject({ method: 'POST', url: `/api/v1/schedules/${scheduleId}/run`, headers: admin });
    expect(run.statusCode).toBe(202);
    const runId = run.json().data.id as string;
    await waitWhile(async () => (await store.get<{ status: string }>('schedule_runs', runId))?.status === 'generating', '(await store.get<{ status: string }>(\'schedule_runs\', runId))?.status === \'generating\'');
    expect(await store.get('schedule_runs', runId)).toMatchObject({ status: 'completed' });

    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${projectId}`, headers: admin })).statusCode).toBe(204);
    expect(await store.get('schedule_runs', runId)).toBeNull();
    expect((await store.all<{ runId: string }>('schedule_files')).some((f) => f.runId === runId)).toBe(false);
    expect(await store.get('schedules', scheduleId)).toBeNull();
  });
});

describe('projects', () => {
  it('only an admin deletes one (it erases results, decisions and history for everyone)', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: analyst, payload: { name: 'ops-delete', repository: git.url } });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().data.id as string;
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: analyst })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBe(204);
  });
});

/**
 * A rollout starts the new server before it stops the old one (EasyPanel
 * restarts start-first): in production on 2026-12-19 the new server's boot
 * closed as interrupted an analysis the old one was still running, and which
 * it then finished. Work is closed only once the process that runs it has
 * stopped: its lease lapsed, or it gave the lease up as it closed.
 */
describe('while another server shares the store', () => {
  it('closes only the work of processes whose lease has lapsed, and the rest once theirs does', async () => {
    const { RUNNING_ANALYSES } = await import('../project-states.js');
    const { recordDelivery } = await import('../push-hook.js');
    const { INSTANCE, LEASE_MS, liveInstances } = await import('../instance.js');
    const { newProjectRecord } = await import('../project-records.js');
    const now = Date.now();
    const at = (ms: number) => new Date(ms).toISOString();
    await store.set('server_instances', 'old-server', { renewedAt: at(now - 5_000) });
    await store.set('server_instances', 'gone-server', { renewedAt: at(now - LEASE_MS - 5_000) });
    const owners = { old: 'old-server', gone: 'gone-server', self: INSTANCE };
    const records = Object.keys(owners).map((who) => newProjectRecord({ name: who, repository: `/srv/lease-${who}` }));
    for (const r of records) await store.set('projects', r.id, r);
    for (const [who, instance] of Object.entries(owners)) {
      await store.set(RUNNING_ANALYSES, `/srv/lease-${who}`, { analysedPath: `/srv/lease-${who}`, name: who, trigger: 'push', startedAt: at(now - 60_000), includeReasoning: false, instance });
      await store.set('schedule_runs', `run-${who}`, { id: `run-${who}`, scheduleId: 's', project: { id: 'p', name: who }, reanalyzed: true, status: 'generating', format: 'html', completedAt: null, error: null, files: [], instance });
      await store.set('batches', `batch-${who}`, { batch_id: `batch-${who}`, status: 'running', created_at: at(now - 60_000), completed_at: null, projects: [{ target: '/x', status: 'running', started_at: at(now - 60_000), completed_at: null }], instance });
      await recordDelivery({ id: `delivery-${who}`, at: at(now - 60_000), event: 'push', repository: 'org/app', ref: 'refs/heads/main', result: 'queued', message: 'queued', projects: [], instance });
    }
    const open = async (who: string) => ({
      analysis: await store.has(RUNNING_ANALYSES, `/srv/lease-${who}`),
      run: (await store.get<{ status: string }>('schedule_runs', `run-${who}`))?.status,
      batch: (await store.get<{ status: string }>('batches', `batch-${who}`))?.status,
      delivery: (await store.get<{ result: string }>('push_deliveries', `delivery-${who}`))?.result,
    });
    const stillOpen = { analysis: true, run: 'generating', batch: 'running', delivery: 'queued' };
    const closed = { analysis: false, run: 'failed', batch: 'failed', delivery: 'failed' };

    // The old server still holds its lease: its work and this server's own are left, the stopped server's is closed
    expect(await recoverAfterRestart(now)).toMatchObject({ analyses: 1, scheduleRuns: 1, batches: 1, deliveries: 1 });
    expect(await open('gone')).toEqual(closed);
    expect(await open('old')).toEqual(stillOpen);
    expect(await open('self')).toEqual(stillOpen);
    expect(await store.has('server_instances', 'gone-server')).toBe(false); // a lapsed lease is removed
    expect((await liveInstances(now)).nextLapse).toBe(now - 5_000 + LEASE_MS);

    // Once its lease lapses, what the old server left open is closed; this server's own work never is
    expect(await recoverAfterRestart(now + LEASE_MS)).toMatchObject({ analyses: 1, scheduleRuns: 1, batches: 1, deliveries: 1 });
    expect(await open('old')).toEqual(closed);
    expect(await open('self')).toEqual(stillOpen);

    await store.delete(RUNNING_ANALYSES, '/srv/lease-self');
    for (const who of Object.keys(owners)) {
      await store.delete('schedule_runs', `run-${who}`);
      await store.delete('batches', `batch-${who}`);
      await store.delete('push_deliveries', `delivery-${who}`);
      await store.delete('analysis_history', `/srv/lease-${who}`);
    }
    for (const r of records) await store.delete('projects', r.id);
  });

  it('closes what the old server left once its lease lapses, without being asked again', async () => {
    const { RUNNING_ANALYSES } = await import('../project-states.js');
    const { LEASE_MS } = await import('../instance.js');
    const { recoverAsLeasesLapse } = await import('../boot-recovery.js');
    const { newProjectRecord } = await import('../project-records.js');
    // A lease that lapses a second from now
    await store.set('server_instances', 'leaving-server', { renewedAt: new Date(Date.now() - LEASE_MS + 1_000).toISOString() });
    const record = newProjectRecord({ name: 'leaving', repository: '/srv/lease-leaving' });
    await store.set('projects', record.id, record);
    await store.set(RUNNING_ANALYSES, '/srv/lease-leaving', { analysedPath: '/srv/lease-leaving', name: 'leaving', trigger: 'push', startedAt: new Date(Date.now() - 60_000).toISOString(), includeReasoning: false, instance: 'leaving-server' });
    const errors: unknown[] = [];
    const stop = recoverAsLeasesLapse((err) => errors.push(err));
    try {
      await new Promise((r) => setTimeout(r, 300));
      expect(await store.has(RUNNING_ANALYSES, '/srv/lease-leaving')).toBe(true);
      await waitWhile(() => store.has(RUNNING_ANALYSES, '/srv/lease-leaving'), 'the leaving server\'s analysis is still open', 10_000);
    } finally {
      stop();
    }
    expect(errors).toEqual([]);
    expect((await store.get<Array<{ error: string | null }>>('analysis_history', '/srv/lease-leaving'))?.at(-1)).toMatchObject({ error: INTERRUPTED });
    await store.delete('analysis_history', '/srv/lease-leaving');
    await store.delete('projects', record.id);
  }, 20_000);
});
