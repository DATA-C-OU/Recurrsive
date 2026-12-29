/**
 * A project stays current by itself, on the real server and engine and a
 * real git server: what moved, what another version analyzed and what was
 * asked outside a day ago is analyzed again with nobody asking; only when
 * nothing else runs, after a rest, and where nobody turned it off; and what
 * cannot be read or fails is said on the project, and not tried all day.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { headOf } from '../checkout.js';
import { projects } from '../project-states.js';
import { LOOKS, type KeptLook, type Look } from '../project-looks.js';
import type { ProjectRecord, ShownProject } from '../project-records.js';
import { STOPPED } from '../boot-recovery.js';
import { lookAtProjects } from '../staying-current.js';
import { allowJobs, stopJobs } from '../jobs.js';
import { store } from '../store.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
let app: FastifyInstance;
let git: GitServer;
let id = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'current-admin')).token}` };

const project = async (): Promise<ShownProject> => (await app.inject({ method: 'GET', url: `/api/v1/projects/${id}`, headers: admin })).json().data as ShownProject;
const runs = async (): Promise<unknown[]> => (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${id}`, headers: admin })).json().data as unknown[];
const look = async (inMinutes: number): Promise<Look | null> => {
  await lookAtProjects(Date.now() + inMinutes * MINUTE);
  return (await project()).look;
};
const change = async (changes: Partial<ProjectRecord>): Promise<void> => store.set('projects', id, { ...(await store.get<ProjectRecord>('projects', id))!, ...changes });
const settings = (payload: Record<string, unknown>) => app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload });
const choose = (keepCurrent: boolean | null) => app.inject({ method: 'PUT', url: `/api/v1/projects/${id}`, headers: admin, payload: { keepCurrent } });

beforeAll(async () => {
  git = await startGitServer({ 'src/token.ts': 'export const resetToken = Math.random().toString(36);\n', 'package.json': JSON.stringify({ name: 'current-app', private: true }) });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  id = (await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, include_reasoning: false } })).json().project.id as string;
  await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the first analysis');
});
beforeEach(() => store.delete(LOOKS, id));
afterAll(async () => {
  await app.close();
  await git.close();
});

describe('a project stays current by itself', () => {
  it('says that nothing changed, and is looked at every quarter of an hour', async () => {
    expect(await project()).toMatchObject({ staysCurrent: true, look: null });
    expect(await look(0)).toMatchObject({ found: 'current', why: null, says: 'Its code is as it was analyzed.' });
    expect(await lookAtProjects(Date.now() + 5 * MINUTE)).toEqual([]);
    expect(await lookAtProjects(Date.now() + 16 * MINUTE)).toEqual([id]);
    expect(await runs()).toHaveLength(1);
  });

  it('analyzes code that moved, so that a fix is verified with nobody asking and nothing set up at the host', async () => {
    // A branch whose name ends as the default one's ref does is another branch
    await git.commit({ 'src/other.ts': 'export const other = 1;\n' }, 'elsewhere', 'a/refs/heads/main');
    expect(await headOf(git.url, 'main')).toBe((await project()).commit);
    await git.commit({ 'src/token.ts': "import { randomBytes } from 'node:crypto';\nexport const resetToken = randomBytes(16).toString('hex');\n" }, 'a token nobody can guess');
    // A quarter of an hour after an analysis at the soonest
    expect(await look(1)).toMatchObject({ found: 'resting', why: 'moved', says: expect.stringMatching(/^It is out of date, because its code had moved\. It is analyzed again in 1[34] minutes/) });
    expect(await runs()).toHaveLength(1);
    // When it has rested, as was said: not a quarter of an hour after it was last looked at
    await store.set<KeptLook>(LOOKS, id, { look: { ...(await project()).look!, at: new Date(Date.now() + 14 * MINUTE).toISOString() }, remembered: {} });
    expect(await look(17)).toMatchObject({ found: 'analyzed', why: 'moved', says: 'Analyzed again, because its code had moved.' });
    expect(await runs()).toHaveLength(2);
    const outcomes = (await app.inject({ method: 'GET', url: `/api/v1/outcomes?project=${id}`, headers: admin })).json().data as Array<{ ruleId: string; after: number }>;
    expect(outcomes).toContainEqual(expect.objectContaining({ ruleId: 'security.insecure-random-token', after: 0 }));
  });

  it('analyzes what a different version of the product had, and what it asked outside a day ago', async () => {
    await change({ engineVersion: 'another' });
    expect(await project()).toMatchObject({ engineChanged: true });
    expect(await look(16)).toMatchObject({ found: 'analyzed', why: 'upgraded' });
    expect(await project()).toMatchObject({ engineChanged: false, asksOutside: false });

    await change({ asksOutside: true });
    expect(await look(16)).toMatchObject({ found: 'current' });
    expect(await look(DAY / MINUTE + 1)).toMatchObject({ found: 'analyzed', why: 'answers', says: 'Analyzed again, because what it asks about known vulnerabilities was a day old.' });
  });

  it('rests the longer the more an analysis took, and a day at most', async () => {
    await change({ engineVersion: 'another' });
    const took = (minutes: number) => store.set<KeptLook>(LOOKS, id, { look: { at: new Date(0).toISOString(), found: 'analyzed', why: 'moved', says: '' }, remembered: { tookMs: minutes * MINUTE } });
    await took(10);
    expect(await look(60)).toMatchObject({ found: 'resting', says: expect.stringMatching(/again in 1(29|30) minutes: after each analysis a project rests, the longer the more it took\.$/) });
    await took(600);
    expect(await look(DAY / MINUTE - 5)).toMatchObject({ found: 'resting' });
    expect(await look(DAY / MINUTE + 5)).toMatchObject({ found: 'analyzed' });
  });

  it('has a model explain what it analyzes by itself once a day at most', async () => {
    await settings({ enable_reasoning: true });
    const explained = async (inMinutes: number): Promise<unknown> => {
      await change({ engineVersion: 'another' });
      expect(await look(inMinutes)).toMatchObject({ found: 'analyzed' });
      return ((await runs()) as Array<{ includeReasoning: boolean; startedAt: string }>).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]!.includeReasoning;
    };
    try {
      expect(await explained(16)).toBe(true);
      expect(await explained(40)).toBe(false);
      expect(await explained(DAY / MINUTE + 17)).toBe(true);
    } finally {
      await settings({ enable_reasoning: false });
    }
  });

  it('explains a project as its admin chose for it, whatever the server\'s setting and whoever starts the analysis', async () => {
    const explain = (explained: boolean | null, headers = admin) => app.inject({ method: 'PUT', url: `/api/v1/projects/${id}`, headers, payload: { explained } });
    const last = async (): Promise<boolean> => ((await runs()) as Array<{ includeReasoning: boolean; startedAt: string }>).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]!.includeReasoning;
    const byItself = async (): Promise<boolean> => {
      await store.delete(LOOKS, id);
      await change({ engineVersion: 'another' });
      expect(await look(16)).toMatchObject({ found: 'analyzed' });
      return last();
    };
    const ask = async (payload: object, headers = admin) => {
      const res = await app.inject({ method: 'POST', url: `/api/v1/analyze?project=${id}`, headers, payload });
      await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the analysis to end');
      return res;
    };
    const analyst = { authorization: `Bearer ${(await signIn('analyst', 'current-analyst')).token}` };
    expect((await explain(false, analyst)).statusCode).toBe(403);
    await settings({ enable_reasoning: true });
    try {
      expect((await explain(false)).json().data).toMatchObject({ explained: false });
      expect(await byItself()).toBe(false);
      expect((await ask({})).statusCode).toBe(202);
      expect(await last()).toBe(false);
      // Asked for outright it is an admin's to give, by the project's name as by its address
      for (const res of [await ask({ include_reasoning: true }, analyst), await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: analyst, payload: { gitUrl: git.url, include_reasoning: true } })]) {
        expect(res.statusCode).toBe(403);
        expect(res.json()).toMatchObject({ code: 'REASONING_OFF', message: expect.stringMatching(/^Language-model explanations are off for app, under its settings/) });
      }
      await ask({ include_reasoning: true });
      expect(await last()).toBe(true);
      // Following the server again, and explained where the server's are not
      await explain(null);
      expect(await byItself()).toBe(true);
      await settings({ enable_reasoning: false });
      expect(await byItself()).toBe(false);
      await explain(true);
      expect(await byItself()).toBe(true);
      expect((await ask({ include_reasoning: true }, analyst)).statusCode).toBe(202);
    } finally {
      await explain(null);
      await settings({ enable_reasoning: false });
    }
  }, 60_000);

  it('stands behind what somebody asked for, and does nothing where it is turned off', async () => {
    await change({ engineVersion: 'another' });
    const asked = app.inject({ method: 'POST', url: `/api/v1/analyze?project=${id}`, headers: admin, payload: { include_reasoning: false } });
    await waitWhile(() => projects.runningAnalysis() === null && projects.queued() === 0, 'the analysis to start');
    expect(await lookAtProjects(Date.now() + DAY)).toEqual([]);
    await asked;
    await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the analysis to end');

    await change({ engineVersion: 'another' });
    expect((await settings({ keep_current: false })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/config', headers: admin })).json().data.current).toEqual({ kept: false, looks_every_minutes: 15 });
    expect(await lookAtProjects(Date.now() + DAY)).toEqual([]);
    expect(await project()).toMatchObject({ staysCurrent: false, look: null });
    // A project chooses for itself, and follows the server again when it has no choice
    expect((await choose(true)).json().data).toMatchObject({ keepCurrent: true, staysCurrent: true });
    expect(await look(16)).toMatchObject({ found: 'analyzed' });
    await settings({ keep_current: true });
    expect((await choose(false)).json().data).toMatchObject({ staysCurrent: false, look: null });
    expect(await lookAtProjects(Date.now() + DAY)).toEqual([]);
    expect((await choose(null)).json().data).toMatchObject({ staysCurrent: true });
  });

  it('says why an analysis failed, and tries the same code again in a day, or once it moves', async () => {
    await git.commit({ 'src/more.ts': 'export const more = 1;\n' }, 'more');
    process.env[PRODUCT.setting('MAX_REPOSITORY_FILES')] = '1';
    try {
      expect(await look(16)).toMatchObject({ found: 'failed', why: 'moved', says: expect.stringMatching(/^It was analyzed again, because its code had moved, and that failed: .+\. It is tried again when its code moves, or in a day\.$/) });
      const failed = (await runs()).length;
      const said = (await project()).look!.says;
      expect(await look(40)).toMatchObject({ found: 'failed', says: said });
      expect(await runs()).toHaveLength(failed);
      expect(await look(DAY / MINUTE + 17)).toMatchObject({ found: 'failed' });
      expect(await runs()).toHaveLength(failed + 1);
      await store.set<KeptLook>(LOOKS, id, { look: (await project()).look!, remembered: { failed: { of: 'that code', at: Date.now() + 16 * MINUTE, look: (await project()).look! } } });
      delete process.env[PRODUCT.setting('MAX_REPOSITORY_FILES')];
      // Code that moves on is tried once the project has rested from what failed
      await git.commit({ 'src/more.ts': 'export const more = 2;\n' }, 'more still');
      expect(await look(20)).toMatchObject({ found: 'resting', why: 'moved' });
      expect(await look(40)).toMatchObject({ found: 'analyzed' });
    } finally {
      delete process.env[PRODUCT.setting('MAX_REPOSITORY_FILES')];
    }
  });

  it('takes up again what the server itself cut short by stopping, as no failure of the project', async () => {
    await change({ engineVersion: 'another' });
    const looked = lookAtProjects(Date.now() + 16 * MINUTE);
    await waitWhile(() => projects.runningAnalysis() === null, 'the analysis to start');
    await stopJobs(STOPPED);
    try {
      expect(await looked).toEqual([]);
    } finally {
      allowJobs();
    }
    expect((await project()).look).toBeNull();
    expect(await look(17)).toMatchObject({ found: 'analyzed', why: 'upgraded' });
  });

  it('says that a repository did not answer, records no failed run, and forgets a project that is deleted', async () => {
    const before = (await runs()).length;
    await change({ branch: 'gone' });
    expect(await look(16)).toMatchObject({ found: 'unreachable', says: 'Its repository could not be looked at: The repository has no branch "gone".' });
    await change({ branch: null });
    expect(await runs()).toHaveLength(before);
    // An analysis that went well since answers it: nobody is warned of what is settled
    await app.inject({ method: 'POST', url: `/api/v1/analyze?project=${id}`, headers: admin, payload: { include_reasoning: false } });
    await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the analysis to end');
    expect((await project()).look).toMatchObject({ found: 'current', says: 'It was analyzed after the server last looked.' });
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBeLessThan(300);
    expect(await store.get(LOOKS, id)).toBeNull();
    expect(await lookAtProjects(Date.now() + DAY)).toEqual([]);
  });
});
