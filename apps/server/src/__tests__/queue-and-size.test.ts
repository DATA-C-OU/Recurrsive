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
import { measureCheckout } from '../state.js';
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

describe('the size of a cloned repository', () => {
  it('beyond RECURRSIVE_MAX_REPOSITORY_FILES, is refused naming the limit, and its clone removed', async () => {
    process.env['RECURRSIVE_MAX_REPOSITORY_FILES'] = '2';
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'REPOSITORY_TOO_LARGE' });
    expect(res.json().message).toBe('The repository has more than 2 files (without .git), the most this server analyses (RECURRSIVE_MAX_REPOSITORY_FILES). Its clone was removed; an operator can raise the limit.');
    expect(await exists(analysedPathOf(git.url))).toBe(false);
  });

  it('beyond RECURRSIVE_MAX_REPOSITORY_MB, likewise; within both limits it is analyzed', async () => {
    await git.commit({ 'data/blob.txt': 'x'.repeat(1_200_000) }, 'a large file');
    process.env['RECURRSIVE_MAX_REPOSITORY_MB'] = '1';
    const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(res.statusCode).toBe(422);
    expect(res.json().message).toContain('more than 1 MB of files (without .git), the most this server analyses (RECURRSIVE_MAX_REPOSITORY_MB)');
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
