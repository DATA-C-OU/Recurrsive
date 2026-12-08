/**
 * Operations found by the server review of 2026-12-06, on the real server,
 * store, file system and a real git server: what a restart interrupted is
 * closed as interrupted (never "running" for ever) and stale clones go; a
 * failed clone leaves nothing behind; batch IDs never repeat; schedules run
 * at most every 15 minutes and are capped; only an admin deletes a project.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, utimes, access, rm } from 'node:fs/promises';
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
import { createToken } from '../middleware/auth.js';
import { store } from '../store.js';
import { cloneRepository } from '../state.js';
import { analysedPathOf } from '../project-records.js';
import { recoverAfterRestart, INTERRUPTED } from '../boot-recovery.js';
import { MAX_SCHEDULES } from '../routes/scheduling.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';

let app: FastifyInstance;
let git: GitServer;
const admin = { authorization: `Bearer ${createToken('ops-admin', 'admin')}` };
const analyst = { authorization: `Bearer ${createToken('ops-analyst', 'analyst')}` };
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

    // An analysis kept twice, under its analysed path and under its project's ID: the second copy goes
    await store.set('projects', 'proj-dup', { id: 'proj-dup', name: 'dup', repository: '/tmp/dup' });
    await store.set('analysis_cache', 'proj-dup', { findings: [] });
    await store.set('analysis_cache', '/tmp/dup-analysed', { findings: [] });

    const report = await recoverAfterRestart();
    expect(report).toMatchObject({ scheduleRuns: 1, batches: 1, clones: 1, duplicateCaches: 1 });
    expect(await store.has('analysis_cache', 'proj-dup')).toBe(false);
    expect(await store.has('analysis_cache', '/tmp/dup-analysed')).toBe(true);
    await store.delete('projects', 'proj-dup');
    await store.delete('analysis_cache', '/tmp/dup-analysed');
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
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'ops-schedules', gitUrl: git.url, branch: 'schedules' } });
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
  it('takes its exports, its schedules and their reports with it', async () => {
    const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, branch: 'main', include_reasoning: false } });
    expect(started.statusCode, started.body).toBe(202);
    const projectId = started.json().project.id as string;
    const { projects } = await import('../project-states.js');
    for (let i = 0; i < 200 && (projects.runningAnalysis() || projects.queued() > 0); i++) await new Promise((r) => setTimeout(r, 25));

    const exported = await app.inject({ method: 'POST', url: `/api/v1/export?project=${projectId}`, headers: admin, payload: { format: 'json', scope: 'all' } });
    expect(exported.statusCode, exported.body).toBe(201);
    const exportId = (exported.json().data ?? exported.json()).export_id as string;
    const schedule = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: admin, payload: { name: 'weekly', schedule: '0 6 * * 1', projectId, reanalyze: false } });
    expect(schedule.statusCode, schedule.body).toBe(201);
    const scheduleId = schedule.json().data.id as string;
    const run = await app.inject({ method: 'POST', url: `/api/v1/schedules/${scheduleId}/run`, headers: admin });
    expect(run.statusCode).toBe(202);
    const runId = run.json().data.id as string;
    for (let i = 0; i < 200 && (await store.get<{ status: string }>('schedule_runs', runId))?.status === 'generating'; i++) await new Promise((r) => setTimeout(r, 25));
    expect(await store.get('schedule_runs', runId)).toMatchObject({ status: 'completed' });

    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${projectId}`, headers: admin })).statusCode).toBe(204);
    expect(await store.get('exports', exportId)).toBeNull();
    expect(await store.get('export_files', exportId)).toBeNull();
    expect(await store.get('schedule_runs', runId)).toBeNull();
    expect((await store.all<{ runId: string }>('schedule_files')).some((f) => f.runId === runId)).toBe(false);
    expect(await store.get('schedules', scheduleId)).toBeNull();
  });
});

describe('projects', () => {
  it('only an admin deletes one (it erases results, decisions and history for everyone)', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: analyst, payload: { name: 'ops-delete', gitUrl: git.url } });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().data.id as string;
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: analyst })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBe(204);
  });
});
