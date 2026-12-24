/**
 * Bounds on analyses, on the real server, store, file system and a real git
 * server, with small limits set here: the queue of analyses waiting their
 * turn (RECURRSIVE_MAX_QUEUED_ANALYSES) refuses one more with 429, a batch
 * records an entry it could not queue as refused, and a clone larger than
 * RECURRSIVE_MAX_REPOSITORY_FILES files or RECURRSIVE_MAX_REPOSITORY_MB
 * megabytes is removed and refused, naming the limit.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { access, cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { measureCheckout } from '../checkout.js';
import { analysedPathOf } from '../project-records.js';
import { runBatchAnalysis, type BatchRun } from '../routes/batch.js';
import { store } from '../store.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const admin = { authorization: `Bearer ${(await signIn('admin', 'queue-admin')).token}` };
const exists = (p: string) => access(p).then(() => true, () => false);

let app: FastifyInstance;
let base = '';
let git: GitServer;

async function idle(): Promise<void> {
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'recurrsive-queue-'));
  process.env['RECURRSIVE_ALLOWED_PATHS'] = tmpdir();
  git = await startGitServer({ 'README.md': '# big\n', 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 2;\n' });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterEach(async () => {
  delete process.env['RECURRSIVE_MAX_QUEUED_ANALYSES'];
  delete process.env['RECURRSIVE_MAX_REPOSITORY_FILES'];
  delete process.env['RECURRSIVE_MAX_REPOSITORY_MB'];
  await idle();
});

afterAll(async () => {
  await app.close();
  await git.close();
  await rm(base, { recursive: true, force: true });
});

describe('the analysis queue', () => {
  it('refuses one more analysis than RECURRSIVE_MAX_QUEUED_ANALYSES with 429; a batch records the entries it could not queue', async () => {
    process.env['RECURRSIVE_MAX_QUEUED_ANALYSES'] = '1';
    // The analysis running holds its turn while its clone hangs (a git host that never answers, until it is closed),
    // and one more waits behind it: the queue is full for as long as the test needs
    const sockets = new Set<Socket>();
    const hanging = createHttpServer(() => undefined);
    hanging.on('connection', (s) => sockets.add(s));
    await new Promise<void>((r) => hanging.listen(0, '127.0.0.1', r));
    const third = join(base, 'third');
    await cp(FIXTURE, third, { recursive: true });
    const other = join(base, 'other');
    await cp(FIXTURE, other, { recursive: true });

    const running = projects.start({ gitUrl: `http://127.0.0.1:${(hanging.address() as AddressInfo).port}/stuck.git`, trigger: 'manual' });
    await waitWhile(() => !projects.runningAnalysis(), '!projects.runningAnalysis()');
    const waiting = projects.start({ path: other, trigger: 'schedule' });
    await waitWhile(() => projects.queued() < 1, 'projects.queued() < 1');
    expect(projects.queued()).toBe(1);
    expect(projects.runningAnalysis()).not.toBeNull();

    // A batch is refused at once
    const batch = await app.inject({ method: 'POST', url: '/api/v1/batch/analyze', headers: admin, payload: { projects: [other] } });
    expect(batch.statusCode).toBe(429);
    expect(batch.json()).toMatchObject({ code: 'QUEUE_FULL' });
    expect(batch.json().message).toBe('The analysis queue is full: 1 analysis waits for a turn, the most this server queues (RECURRSIVE_MAX_QUEUED_ANALYSES=1). Try again when some have run.');

    // So is a push or a schedule queued directly
    await expect(projects.start({ path: other, trigger: 'push' })).rejects.toMatchObject({ statusCode: 429, code: 'QUEUE_FULL' });

    // An entry of a batch whose turn comes while the queue is full is recorded as refused, with why
    await store.set<BatchRun>('batches', 'batch_full', {
      batch_id: 'batch_full', status: 'pending', created_at: new Date().toISOString(), completed_at: null,
      projects: [{ target: other, status: 'pending', started_at: null, completed_at: null }, { target: third, status: 'pending', started_at: null, completed_at: null }],
    });
    await runBatchAnalysis('batch_full');
    const recorded = await store.get<BatchRun>('batches', 'batch_full');
    expect(recorded?.status).toBe('failed');
    expect(recorded?.projects.map((p) => p.status)).toEqual(['failed', 'failed']);
    for (const p of recorded!.projects) expect(p.error).toMatch(/^Refused: The analysis queue is full: .*RECURRSIVE_MAX_QUEUED_ANALYSES=1/);

    // The host goes away: the stuck clone fails, and the one waiting has its turn
    for (const s of sockets) s.destroy();
    hanging.close();
    await expect(running).rejects.toMatchObject({ statusCode: 422 });
    await (await waiting).done;
    expect(projects.queued()).toBe(0);
  }, 60_000);
});

describe('a person\'s request while another analysis runs', () => {
  /** An analysis that holds its turn for as long as the test needs: its clone asks a host that never answers. */
  async function holdTheTurn(): Promise<{ running: Promise<unknown>; let: () => void }> {
    const sockets = new Set<Socket>();
    const hanging = createHttpServer(() => undefined);
    hanging.on('connection', (s) => sockets.add(s));
    await new Promise<void>((r) => hanging.listen(0, '127.0.0.1', r));
    const running = projects.start({ gitUrl: `http://127.0.0.1:${(hanging.address() as AddressInfo).port}/stuck.git`, trigger: 'schedule' });
    running.catch(() => undefined); // each test says how it ends
    await waitWhile(() => !projects.runningAnalysis(), '!projects.runningAnalysis()');
    return { running, let: () => { for (const s of sockets) s.destroy(); hanging.close(); } };
  }
  const ask = (payload: Record<string, string>) => app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload });
  const statusOf = async (project: string) => (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${project}`, headers: admin })).json().data;
  const historyOf = async (project: string) => (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${project}`, headers: admin })).json().data as Array<{ status: string; startedAt: string; error?: string }>;

  it('takes its place in the line and says how many run before it; asked again, it keeps that place', async () => {
    const first = join(base, 'first-in-line');
    const second = join(base, 'second-in-line');
    await cp(FIXTURE, first, { recursive: true });
    await cp(FIXTURE, second, { recursive: true });
    const turn = await holdTheTurn();

    const one = await ask({ path: first });
    expect(one.statusCode, one.body).toBe(202);
    expect(one.json()).toMatchObject({ message: 'Analysis queued: 1 analysis runs before it.', project: { name: 'first-in-line' }, status: { phase: 'idle', waiting: { ahead: 1 }, queued: 1 } });
    const two = await ask({ path: second });
    expect(two.json()).toMatchObject({ message: 'Analysis queued: 2 analyses run before it.', status: { waiting: { ahead: 2 }, queued: 2 } });
    const again = await ask({ path: first });
    expect(again.statusCode).toBe(202);
    expect(again.json()).toMatchObject({ message: 'Analysis queued: 1 analysis runs before it.', project: { id: one.json().project.id }, status: { waiting: { ahead: 1 }, queued: 2 } });

    // The workspace's queue names who waits, first in line first
    const line = (await app.inject({ method: 'GET', url: '/api/v1/analysis/queue', headers: admin })).json().data;
    expect(line).toMatchObject({ running: { name: 'stuck', trigger: 'schedule' }, queued: 2, waiting: [{ projectId: one.json().project.id, name: 'first-in-line' }, { projectId: two.json().project.id, name: 'second-in-line' }] });

    // The project is recorded when it takes its place: its page says it waits, and it is not deleted from under its turn
    expect(await statusOf(one.json().project.id)).toMatchObject({ phase: 'idle', project_id: one.json().project.id, waiting: { ahead: 1 }, queued: 2 });
    const removed = await app.inject({ method: 'DELETE', url: `/api/v1/projects/${one.json().project.id}`, headers: admin });
    expect(removed.statusCode).toBe(409);
    expect(removed.json()).toMatchObject({ code: 'ANALYSIS_RUNNING' });

    // The turn is given up: each has its own, in the order it was asked for
    turn.let();
    await expect(turn.running).rejects.toMatchObject({ statusCode: 422 });
    await idle();
    const [ranFirst] = await historyOf(one.json().project.id);
    const [ranSecond] = await historyOf(two.json().project.id);
    expect([ranFirst?.status, ranSecond?.status]).toEqual(['success', 'success']);
    expect(Date.parse(ranFirst!.startedAt)).toBeLessThanOrEqual(Date.parse(ranSecond!.startedAt));
    expect(await statusOf(one.json().project.id)).toMatchObject({ phase: 'complete', waiting: null, queued: 0 });
  }, 90_000);

  it('refuses a second analysis of the project being analyzed now, naming it', async () => {
    const only = join(base, 'analyzed-now');
    await cp(FIXTURE, only, { recursive: true });
    const started = await ask({ path: only });
    expect(started.statusCode, started.body).toBe(202);
    expect(started.json()).toMatchObject({ message: 'Analysis started', status: { waiting: null } });
    const again = await ask({ path: only });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'ANALYSIS_RUNNING', message: 'analyzed-now is being analyzed now; its results follow when it finishes.' });
  }, 60_000);

  it('says what is wrong with an address when it is given, not when its turn comes', async () => {
    const turn = await holdTheTurn();
    const before = (await store.all('projects')).length;
    const nowhere = await ask({ gitUrl: git.url.replace(/app\.git$/, 'nothing-here.git') });
    expect(nowhere.statusCode, nowhere.body).toBe(422);
    expect(nowhere.json()).toMatchObject({ code: 'CLONE_FAILED' });
    const noBranch = await ask({ gitUrl: git.url, branch: 'no-such-branch' });
    expect(noBranch.statusCode).toBe(422);
    expect(noBranch.json()).toMatchObject({ code: 'CLONE_FAILED', message: 'The repository has no branch "no-such-branch".' });
    expect((await store.all('projects')).length).toBe(before);
    expect(projects.queued()).toBe(0);
    turn.let();
    await expect(turn.running).rejects.toMatchObject({ statusCode: 422 });
  }, 60_000);

  it('records in the project\'s history an analysis whose repository could not be fetched when its turn came', async () => {
    const turn = await holdTheTurn();
    const queued = await ask({ gitUrl: git.url });
    expect(queued.statusCode, queued.body).toBe(202);
    expect(queued.json()).toMatchObject({ project: { name: 'app' }, status: { waiting: { ahead: 1 } } });
    // While it waits, the server is told to analyze nothing this large: its clone is refused when its turn comes
    process.env['RECURRSIVE_MAX_REPOSITORY_FILES'] = '2';
    turn.let();
    await expect(turn.running).rejects.toMatchObject({ statusCode: 422 });
    await idle();
    const history = await historyOf(queued.json().project.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: 'error', findingCount: 0 });
    expect(history[0]!.error).toContain('more than 2 files (without .git), the most this server analyzes');
    expect(await statusOf(queued.json().project.id)).toMatchObject({ phase: 'error', waiting: null });
    expect(await exists(analysedPathOf(git.url))).toBe(false);
  }, 90_000);

  it('from the request to its end, a project\'s status is that analysis\'s: never the one before it', async () => {
    const turn = await holdTheTurn();
    const queued = await ask({ gitUrl: git.url });
    expect(queued.statusCode, queued.body).toBe(202);
    const id = queued.json().project.id as string;
    const before = await statusOf(id);
    expect(before.waiting).toEqual({ ahead: 1 });

    // Read as fast as a page or a script could, from the wait to the end
    const seen = new Set<string>();
    let reading = true;
    const reader = (async () => {
      while (reading) {
        const s = await statusOf(id);
        seen.add(s.waiting ? 'waits' : s.startedAt === before.startedAt ? 'the analysis before' : `${s.phase}: ${s.message}`);
        await new Promise((r) => setImmediate(r));
      }
    })();
    turn.let();
    await expect(turn.running).rejects.toMatchObject({ statusCode: 422 });
    await idle();
    reading = false;
    await reader;

    // Its turn came, its repository was fetched, it ran: at no moment did the project read as done with the earlier analysis
    expect([...seen]).not.toContain('the analysis before');
    expect([...seen]).toContain('waits');
    expect([...seen]).toContain('collecting: Fetching the repository…');
    expect(await statusOf(id)).toMatchObject({ phase: 'complete', waiting: null });
    expect((await historyOf(id))[0]).toMatchObject({ status: 'success' });
  }, 90_000);
});

describe('the size of a cloned repository', () => {
  it('beyond RECURRSIVE_MAX_REPOSITORY_FILES, is refused naming the limit, and its clone removed', async () => {
    process.env['RECURRSIVE_MAX_REPOSITORY_FILES'] = '2';
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'REPOSITORY_TOO_LARGE' });
    expect(res.json().message).toBe('The repository has more than 2 files (without .git), the most this server analyzes (RECURRSIVE_MAX_REPOSITORY_FILES). Its clone was removed; an operator can raise the limit.');
    expect(await exists(analysedPathOf(git.url))).toBe(false);
  });

  it('beyond RECURRSIVE_MAX_REPOSITORY_MB, likewise; within both limits it is analyzed', async () => {
    await git.commit({ 'data/blob.txt': 'x'.repeat(1_200_000) }, 'a large file');
    process.env['RECURRSIVE_MAX_REPOSITORY_MB'] = '1';
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode).toBe(422);
    expect(res.json().message).toContain('more than 1 MB of files (without .git), the most this server analyzes (RECURRSIVE_MAX_REPOSITORY_MB)');
    expect(await exists(analysedPathOf(git.url))).toBe(false);

    process.env['RECURRSIVE_MAX_REPOSITORY_MB'] = '2';
    const ok = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(ok.statusCode, ok.body).toBe(202);
  });

  it('is measured without .git and without following a symbolic link', async () => {
    const dir = join(base, 'measured');
    await mkdir(join(dir, '.git'), { recursive: true });
    await writeFile(join(dir, '.git', 'pack'), 'p'.repeat(5000));
    await mkdir(join(dir, 'src'), { recursive: true });
    await writeFile(join(dir, 'src', 'a.ts'), 'a'.repeat(100));
    await writeFile(join(base, 'outside.bin'), 'o'.repeat(50_000));
    await symlink(join(base, 'outside.bin'), join(dir, 'src', 'link'));
    const size = await measureCheckout(dir, { files: 1000, bytes: 1_000_000 });
    expect(size.files).toBe(2);
    expect(size.bytes).toBeLessThan(100 + 1000); // the file, and the link itself (its target's path), never the target
  });
});
