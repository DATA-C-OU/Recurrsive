/**
 * A project's repository moves: it is renamed, transferred to another owner,
 * or its directory is moved. It is the same repository at a new address, and
 * the project follows it with everything recorded about it. Another
 * repository is refused, as before: it is a new project.
 *
 * Real behavior on real repositories: the server, an analysis, git.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { createServer } from '../index.js';
import { addToLedger } from '../run-history.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let app: FastifyInstance;
let root = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'moved-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'moved-analyst')).token}` };

const git = (directory: string, ...args: string[]): string => execFileSync('git', ['-C', directory, '-c', 'commit.gpgsign=false', ...args], {
  env: { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' },
}).toString();

async function analyze(path: string): Promise<{ id: string; slug: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  const project = res.json().project as { id: string; slug: string };
  return await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${project.slug}`, headers: admin })).json().data;
    if (s.phase === 'complete' && !s.running) return project;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

async function read<T>(url: string): Promise<T> {
  const res = await app.inject({ method: 'GET', url, headers: admin });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as T;
}

/** What is recorded about a project, as its pages read it. */
async function recorded(slug: string): Promise<{ findings: number; open: number; decided: string[]; analyses: number; verified: number }> {
  const findings = await read<{ data: { total: number } }>(`/api/v1/findings/summary?project=${slug}`);
  const all = await read<{ data: Array<{ id: string; status: string }> }>(`/api/v1/opportunities?project=${slug}&limit=200`);
  const timeline = await read<{ data: { snapshots: unknown[] } }>(`/api/v1/timeline?project=${slug}`);
  return {
    findings: findings.data.total,
    open: all.data.filter((o) => o.status === 'proposed' || o.status === 'accepted' || o.status === 'in_progress').length,
    decided: all.data.filter((o) => o.status === 'rejected').map((o) => o.id),
    analyses: timeline.data.snapshots.length,
    verified: (await read<{ total: number }>(`/api/v1/outcomes?project=${slug}`)).total,
  };
}

const moveTo = (id: string, repository: string, headers = admin) => app.inject({ method: 'PUT', url: `/api/v1/projects/${id}`, headers, payload: { repository } });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'moved-'));
  await cp(FIXTURE, join(root, 'first'), { recursive: true });
  git(join(root, 'first'), 'init', '-q', '-b', 'main');
  git(join(root, 'first'), 'add', '-A');
  git(join(root, 'first'), 'commit', '-q', '-m', 'The application');
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
}, 60_000);

afterAll(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
});

describe('a project whose repository moved', () => {
  it('follows it to the new address with everything recorded about it', async () => {
    const first = join(root, 'first');
    const project = await analyze(first);
    // a decision and a verified fix, so that there is more to carry than results
    await addToLedger(first, [{ opportunityId: 'gone', ruleId: 'security.x', kind: 'validated', before: 1, after: 0, at: '2026-12-01T00:00:00.000Z' }]);
    const before = await recorded(project.slug);
    const one = (await read<{ data: Array<{ id: string }> }>(`/api/v1/opportunities?project=${project.slug}&status=open&limit=1`)).data[0]!;
    const decided = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${one.id}?project=${project.slug}`, headers: admin, payload: { status: 'rejected', reason: 'accepted as it is' } });
    expect(decided.statusCode, decided.body).toBe(200);
    const kept = await recorded(project.slug);
    expect(kept.findings).toBeGreaterThan(0);
    expect(kept).toMatchObject({ findings: before.findings, open: before.open - 1, decided: [one.id], analyses: 1, verified: 1 });

    // the same repository at a second address: a clone holds the same branches at the same commits
    const second = join(root, 'second');
    execFileSync('git', ['clone', '-q', first, second]);
    const moved = await moveTo(project.id, second);
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().data).toMatchObject({ id: project.id, slug: project.slug, repository: second });
    // nothing recorded about it is lost, and it is still one project
    expect(await recorded(project.slug)).toEqual(kept);
    expect((await read<{ data: unknown[] }>('/api/v1/projects')).data).toHaveLength(1);

    // analyzed again at its new address: the same project, with its history and its decision
    expect((await analyze(second)).id).toBe(project.id);
    const after = await recorded(project.slug);
    expect(after).toMatchObject({ findings: kept.findings, decided: [one.id], analyses: 2, verified: 1 });
    expect((await read<{ data: unknown[] }>('/api/v1/projects')).data).toHaveLength(1);
  }, 120_000);

  it('refuses another repository, and anyone but an admin', async () => {
    const project = (await read<{ data: Array<{ id: string; slug: string; repository: string }> }>('/api/v1/projects')).data[0]!;
    // the same files with one more commit: other branches' heads, so another repository as far as can be shown
    const other = join(root, 'other');
    await cp(join(root, 'first'), other, { recursive: true });
    await writeFile(join(other, 'NOTES.md'), 'something else\n');
    git(other, 'add', '-A');
    git(other, 'commit', '-q', '-m', 'Something else');
    const refused = await moveTo(project.id, other);
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'REPOSITORY_ANALYSED' });
    expect(refused.json().message).toMatch(/same repository now lives/);
    // a directory that is no repository at all
    expect((await moveTo(project.id, tmpdir())).statusCode).toBe(409);
    // the same repository, asked by someone who is not an admin
    const third = join(root, 'third');
    execFileSync('git', ['clone', '-q', project.repository, third]);
    expect((await moveTo(project.id, third, analyst)).statusCode).toBe(403);
    // nothing changed
    expect((await read<{ data: Array<{ repository: string }> }>('/api/v1/projects')).data[0]!.repository).toBe(project.repository);
  }, 60_000);

  it('follows it when the old address no longer answers, by the commit last analyzed', async () => {
    const project = (await read<{ data: Array<{ id: string; slug: string; repository: string }> }>('/api/v1/projects')).data[0]!;
    const kept = await recorded(project.slug);
    // the directory itself is moved: nothing is left at the old address to compare with
    const gone = project.repository;
    const now = join(root, 'renamed');
    await rename(gone, now);
    const moved = await moveTo(project.id, now);
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().data.repository).toBe(now);
    expect(await recorded(project.slug)).toEqual(kept);
  }, 60_000);
});
