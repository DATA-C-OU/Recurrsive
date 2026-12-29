/**
 * Scheduled reports on the real server and engine: cron validation, stored
 * and downloadable files, the analyzer filter, the scheduler tick, the
 * report.generated event, and the recorded health score. Only the network
 * boundary is replaced.
 */

import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const net = vi.hoisted(() => ({ events: [] as string[] }));
vi.mock('../security/outbound.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../security/outbound.js')>()),
  assertPublicUrl: async (raw: string) => new URL(raw),
  safeFetch: async (_url: string, init: RequestInit = {}) => {
    net.events.push(JSON.parse(String(init.body)).event);
    return new Response('ok', { status: 200 });
  },
}));

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

import { createServer } from '../index.js';
import { dropRetiredScheduleFields, runDueSchedules } from '../routes/scheduling.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'sched-admin')).token}` };

async function analyze(): Promise<void> {
  expect((await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir } })).statusCode).toBe(202);
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

/** "Run now" answers at once; wait for the run to finish. */
async function runNow(scheduleId: string): Promise<{ id: string; status: string; error: string | null; files: Array<{ format: string; downloadUrl: string }>; opportunityCount: number; reanalyzed?: boolean; project: { id: string; name: string } }> {
  const res = await app.inject({ method: 'POST', url: `/api/v1/schedules/${scheduleId}/run`, headers: auth });
  expect(res.statusCode, res.body).toBe(202);
  expect(res.json().data.status).toBe('generating');
  return await eventually(async () => {
    const runs = (await app.inject({ method: 'GET', url: '/api/v1/schedules/history', headers: auth })).json().data;
    const run = runs.find((r: { id: string }) => r.id === res.json().data.id);
    if (run && run.status !== 'generating') return run;
  }, 'the run to finish');
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sched-'));
  await cp(FIXTURE, dir, { recursive: true });
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: `${PRODUCT.name} Fixture`,
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: `${PRODUCT.name} Fixture`,
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2026-12-08T00:00:00.000Z',
    GIT_COMMITTER_DATE: '2026-12-08T00:00:00.000Z',
  };
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: seed deterministic fixture'], { cwd: dir, env: gitEnv });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('scheduled reports', () => {
  it('rejects invalid or impossible cron expressions, unsupported options, and a schedule of no project', async () => {
    const project = (await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'cron checks', repository: dir } })).json().data;
    for (const payload of [
      { name: 'x', schedule: '0 9 * *' },
      { name: 'x', schedule: '61 9 * * *' },
      { name: 'x', schedule: '0 0 31 2 *' },
      { name: 'x', schedule: '0 9 * * *', formats: ['pdf'] },
      { name: 'x', schedule: '0 9 * * *', recipients: ['a@b.c'] },
      { name: 'x', schedule: '0 9 * * *', timezone: 'Europe/Paris' },
    ]) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { ...payload, projectId: project.id } });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    for (const projectId of [undefined, null, '', 'no-such-project']) {
      const res = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'x', schedule: '0 9 * * 1', ...(projectId === undefined ? {} : { projectId }) } });
      expect(res.statusCode, String(projectId)).toBe(400);
    }
    const missing = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'x', schedule: '0 9 * * 1' } });
    expect(missing.json().message).toBe('Field "projectId" is required in the body.');
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${project.id}`, headers: auth })).statusCode).toBe(204);
  });

  it('fails a report-only run of a project never analyzed, saying what to do', async () => {
    const project = (await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'never analyzed', repository: dir } })).json().data;
    const reportOnly = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'early', schedule: '0 9 * * 1', reanalyze: false, projectId: project.slug } })).json().data;
    expect(reportOnly).toMatchObject({ reanalyze: false, projectId: project.id });
    const run = await runNow(reportOnly.id);
    expect(run).toMatchObject({ status: 'failed', files: [], project: { id: project.id, name: 'never analyzed' } });
    expect(run.error).toMatch(/has not been analyzed yet/);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${project.id}`, headers: auth })).statusCode).toBe(204);
    expect(((await app.inject({ method: 'GET', url: '/api/v1/schedules', headers: auth })).json().data as Array<{ id: string }>).some((x) => x.id === reportOnly.id)).toBe(false);
  });

  it('writes the one report of its project in every requested format, and serves the files', async () => {
    await analyze();
    const project = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data.find((p: { repository: string }) => p.repository === dir);
    const health = await app.inject({ method: 'GET', url: '/api/v1/health-score', headers: auth });
    expect(health.statusCode).toBe(200);
    expect(health.json().data).not.toHaveProperty('tech_debt');

    await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: auth, payload: { url: 'https://hooks.example.com/r', events: ['report.generated'] } });
    // A report covers what its analysis checked: a schedule chooses no analyzers of its own
    for (const retired of [{ analyzers: ['security'] }, { includeExecutiveSummary: true }]) {
      const refused = await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'Weekly', schedule: '0 9 * * 1', projectId: project.id, ...retired } });
      expect(refused.statusCode, refused.body).toBe(400);
    }
    const created = await app.inject({
      method: 'POST', url: '/api/v1/schedules', headers: auth,
      payload: { name: 'Weekly', schedule: '0 9 * * 1', formats: ['json', 'sarif'], projectId: project.id },
    });
    expect(created.statusCode, created.body).toBe(201);
    const schedule = created.json().data;
    expect(schedule).not.toHaveProperty('analyzers');
    expect(schedule.nextRunAt).toMatch(/T09:00:00\.000Z$/);
    expect(new Date(schedule.nextRunAt).getUTCDay()).toBe(1);

    const run = await runNow(schedule.id);
    expect(run.status, run.error ?? '').toBe('completed');
    expect(run.reanalyzed).toBe(true);
    expect(run.project).toEqual({ id: project.id, name: project.name });
    expect(run.files.map((f: { format: string }) => f.format)).toEqual(['json', 'sarif']);

    const json = await app.inject({ method: 'GET', url: run.files[0].downloadUrl, headers: auth });
    const report = JSON.parse(json.body) as { report: string; title: string; coverage: { complete: boolean }; opportunities: { open: Array<{ id: string }> } };
    expect(report).toMatchObject({ report: 'analysis', title: `Weekly: ${project.name}`, coverage: { complete: true } });
    // The run counts the open opportunities the report lists
    expect(run.opportunityCount).toBe(report.opportunities.open.length);
    expect(run.opportunityCount).toBeGreaterThan(0);

    const sarif = await app.inject({ method: 'GET', url: run.files[1].downloadUrl, headers: auth });
    expect(sarif.statusCode).toBe(200);
    expect(sarif.headers['content-type']).toContain('application/sarif+json');
    const ids = [...new Set(JSON.parse(sarif.body).runs[0].results.map((r: { properties: { opportunityId: string } }) => r.properties.opportunityId))];
    expect(ids).toEqual(report.opportunities.open.map((o) => o.id));

    expect((await app.inject({ method: 'GET', url: `/api/v1/schedules/runs/${run.id}/html`, headers: auth })).statusCode).toBe(404);
    await new Promise((r) => setTimeout(r, 50));
    expect(net.events).toContain('report.generated');
  });

  it('drops the fields schedules no longer have from stored ones, once', async () => {
    await store.set('schedules', 'stored-before', { id: 'stored-before', name: 'Old', description: '', analyzers: ['security'], includeExecutiveSummary: true, formats: ['html'] });
    expect(await dropRetiredScheduleFields()).toBe(1);
    expect(await store.get('schedules', 'stored-before')).toEqual({ id: 'stored-before', name: 'Old', formats: ['html'] });
    expect(await dropRetiredScheduleFields()).toBe(0);
    await store.delete('schedules', 'stored-before');
  });

  it('is changed through one route: its name, time, formats and re-analysis, paused and resumed, never its project', async () => {
    const project = (await app.inject({ method: 'POST', url: '/api/v1/projects', headers: auth, payload: { name: 'schedule changes', repository: join(tmpdir(), 'schedule-changes') } })).json().data;
    const made = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'weekly', schedule: '0 6 * * 1', projectId: project.id } })).json().data;
    expect(made).not.toHaveProperty('description');
    const change = (payload: Record<string, unknown>, id: string = made.id) => app.inject({ method: 'PUT', url: `/api/v1/schedules/${id}`, headers: auth, payload });

    const changed = await change({ name: 'daily', schedule: '30 7 * * *', formats: ['markdown', 'json'], reanalyze: false });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().data).toMatchObject({ id: made.id, name: 'daily', schedule: '30 7 * * *', formats: ['markdown', 'json'], reanalyze: false, status: 'active', projectId: project.id, totalRuns: 0 });
    // The next run is the new time's
    const next = new Date(changed.json().data.nextRunAt);
    expect([next.getUTCHours(), next.getUTCMinutes()]).toEqual([7, 30]);
    // What was not named stays
    expect((await change({ name: 'every morning' })).json().data).toMatchObject({ name: 'every morning', schedule: '30 7 * * *', nextRunAt: changed.json().data.nextRunAt });

    // Paused, and paused again: asking twice is asking once
    expect((await change({ status: 'paused' })).json().data.status).toBe('paused');
    expect((await change({ status: 'paused' })).json().data.status).toBe('paused');
    // Resumed after its time went by while it was paused: it does not run for the times it was paused through
    await store.set('schedules', made.id, { ...(await store.get<Record<string, unknown>>('schedules', made.id)), nextRunAt: '2020-01-01T07:30:00.000Z' });
    const resumed = (await change({ status: 'active' })).json().data;
    expect(resumed.status).toBe('active');
    expect(new Date(resumed.nextRunAt).getTime()).toBeGreaterThan(Date.now());

    // Refused: another project, a field no schedule has, a time that cannot be, a state only a failed run gives, nothing at all
    for (const payload of [{ projectId: project.id }, { description: 'x' }, { schedule: '61 9 * * *' }, { status: 'error' }, {}]) {
      expect((await change(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect((await change({ projectId: project.id })).json().message).toContain('projectId');
    expect((await change({ name: 'x' }, 'no-such-schedule')).statusCode).toBe(404);
    // No second way to pause one
    expect((await app.inject({ method: 'POST', url: `/api/v1/schedules/${made.id}/toggle`, headers: auth })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${project.id}`, headers: auth })).statusCode).toBe(204);
  });

  it('verifies a fix without anyone re-analyzing: the schedule re-analyses its project', async () => {
    const project = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data.find((p: { repository: string }) => p.repository === dir);
    const opportunities = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${project.id}`, headers: auth })).json().data as Array<{ id: string; tags: string[]; status: string }>;
    const target = opportunities.find((o) => o.tags.includes('security.insecure-random-token'))!;
    for (const status of ['accepted', 'in_progress', 'implemented']) {
      expect((await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${target.id}?project=${project.id}`, headers: auth, payload: { status } })).statusCode).toBe(200);
    }
    const file = join(dir, 'src/server.ts');
    await writeFile(file, (await readFile(file, 'utf8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));

    const schedule = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'nightly', schedule: '0 2 * * *', formats: ['markdown'], projectId: project.slug } })).json().data;
    expect(schedule.projectId).toBe(project.id); // stored by id even when given a slug
    const run = await runNow(schedule.id);
    expect(run.status, run.error ?? '').toBe('completed');

    const after = (await app.inject({ method: 'GET', url: `/api/v1/opportunities/${target.id}?project=${project.id}`, headers: auth })).json().data;
    expect(after.status).toBe('validated');

    // Deleting the schedule removes its runs and files
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/schedules/${schedule.id}`, headers: auth })).statusCode).toBe(204);
    const history = (await app.inject({ method: 'GET', url: '/api/v1/schedules/history', headers: auth })).json().data as Array<{ scheduleId: string }>;
    expect(history.some((r) => r.scheduleId === schedule.id)).toBe(false);
    expect((await app.inject({ method: 'GET', url: `/api/v1/schedules/runs/${run.id}/markdown`, headers: auth })).statusCode).toBe(404);
    const outcomes = (await app.inject({ method: 'GET', url: `/api/v1/outcomes?project=${project.id}`, headers: auth })).json().data as Array<{ kind: string; opportunityId: string }>;
    expect(outcomes.some((o) => o.kind === 'validated' && o.opportunityId === target.id)).toBe(true);
  });

  it('runs due schedules once and advances them', async () => {
    const project = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data.find((p: { repository: string }) => p.repository === dir);
    const created = (await app.inject({ method: 'POST', url: '/api/v1/schedules', headers: auth, payload: { name: 'hourly', schedule: '0 * * * *', formats: ['markdown'], projectId: project.id } })).json().data;
    const due = { ...(await store.get<Record<string, unknown>>('schedules', created.id))!, nextRunAt: new Date(Date.now() - 60_000).toISOString() };
    await store.set('schedules', created.id, due);

    const started = await runDueSchedules();
    expect(started).toBeGreaterThanOrEqual(1);
    const after = ((await app.inject({ method: 'GET', url: '/api/v1/schedules', headers: auth })).json().data as Array<{ id: string; totalRuns: number; nextRunAt: string }>).find((x) => x.id === created.id)!;
    expect(after.totalRuns).toBe(1);
    expect(Date.parse(after.nextRunAt)).toBeGreaterThan(Date.now());
    expect(await runDueSchedules()).toBe(0);
  });
});
