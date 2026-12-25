/**
 * A repository is one project however its address is written: with or
 * without ".git", with a trailing slash, in another letter case. Asked for
 * under another spelling, it is analyzed as the project it already is, and
 * creating it again is refused with that project's name. On the real server
 * and a real git server.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { canonicalRepository } from '@recurrsive/core';
import { isProjectOf } from '../project-records.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';

let app: FastifyInstance;
let git: GitServer;
const admin = { authorization: `Bearer ${(await signIn('admin', 'one-project-admin')).token}` };

async function analyze(gitUrl: string, branch?: string): Promise<{ status: number; project?: { id: string; slug: string }; message?: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl, ...(branch ? { branch } : {}), include_reasoning: false } });
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), 'an analysis runs or waits');
  return { status: res.statusCode, project: res.json().project, message: res.json().message };
}
const listed = async (): Promise<Array<{ id: string; slug: string; repository: string; branch: string | null }>> => (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: admin })).json().data;

beforeAll(async () => {
  git = await startGitServer({ 'package.json': '{ "name": "app" }', 'src/index.ts': 'export const one = 1;\n' }, undefined, 'Team/App.git');
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app.close();
  await git.close();
});

describe('a repository under another spelling of its address', () => {
  it('is analyzed as the project it already is', async () => {
    const first = await analyze(git.url);
    expect(first.status, first.message).toBe(202);
    const other = [git.url.replace(/\.git$/, ''), `${git.url}/`, git.url.replace('Team/App.git', 'team/app.GIT'), git.url.replace('https://', 'HTTPS://')];
    for (const address of other) {
      const again = await analyze(address);
      expect(again.status, `${address}: ${again.message}`).toBe(202);
      expect(again.project, address).toEqual(first.project);
    }
    // One project, under the address it was first given; each run was of it
    expect((await listed()).map((p) => p.repository)).toEqual([git.url]);
    const runs = (await app.inject({ method: 'GET', url: `/api/v1/timeline?project=${first.project!.slug}`, headers: admin })).json().data.snapshots as unknown[];
    expect(runs).toHaveLength(1 + other.length);
  }, 120_000);

  it('is refused as a new project, by the name of the one it is; another branch of it is its own project', async () => {
    const [existing] = await listed();
    const again = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'Again', repository: git.url.replace(/\.git$/, '/') } });
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json()).toMatchObject({ code: 'PROJECT_EXISTS', project: { id: existing!.id } });
    const branch = await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin, payload: { name: 'Next', repository: git.url.replace(/\.git$/, ''), branch: 'next' } });
    expect(branch.statusCode, branch.body).toBe(201);
    expect((await listed()).map((p) => p.branch).sort()).toEqual([null, 'next'].sort());
  });
});

describe('one comparison of addresses', () => {
  it('reads every spelling of one repository as the same, and a directory as itself', () => {
    const forms = ['https://github.com/Org/App.git', 'https://github.com/org/app', 'https://GitHub.com/org/app/', 'git@github.com:Org/App.git', 'ssh://git@github.com/org/app.git'];
    expect(new Set(forms.map(canonicalRepository))).toEqual(new Set(['github.com/org/app']));
    for (const form of forms) expect(isProjectOf({ repository: forms[0]!, branch: null }, form), form).toBe(true);
    expect(isProjectOf({ repository: forms[0]!, branch: null }, forms[1]!, 'next')).toBe(false);
    expect(isProjectOf({ repository: forms[0]!, branch: 'next' }, forms[1]!, 'next')).toBe(true);
    expect(isProjectOf({ repository: forms[0]!, branch: null }, 'https://github.com/org/other')).toBe(false);
    expect(isProjectOf({ repository: '/srv/repos/app', branch: null }, '/srv/repos/app')).toBe(true);
    expect(isProjectOf({ repository: '/srv/repos/app', branch: null }, '/srv/repos/App')).toBe(false);
  });
});
