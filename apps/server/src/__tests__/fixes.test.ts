/**
 * A fix asked for on the server, from the request to what its page reads: a
 * real git server, a real analysis, and the rules asked in jobs;
 * only the model is scripted. What it writes is kept with the finding and
 * changes nothing in the repository.
 */

import { execFile, execFileSync } from 'node:child_process';
import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { closeInterruptedFixes, stopFixes } from '../fixes.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';
import { eventually, waitWhile } from './helpers/eventually.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { scriptedModel } from './helpers/scripted-model.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

const PASSWORD = 'Vq8-rT2xLm9pZ4w';
const FILES = {
  'package.json': JSON.stringify({ name: 'shop', private: true, main: 'src/index.ts', dependencies: { express: '^5.1.0', pg: '^8.16.0' } }),
  'README.md': '# Shop\n',
  'src/index.ts': [
    "import express from 'express';",
    "import { Pool } from 'pg';",
    'const app = express();',
    `const db = new Pool({ password: '${PASSWORD}' });`,
    "app.get('/orders', async (req, res) => {",
    '  const found = await db.query(`SELECT * FROM orders WHERE name = \'${req.query.name}\'`);',
    '  res.json(found.rows);',
    '});',
    'app.listen(3000);',
    '',
  ].join('\n'),
};
const BOUND = "  const found = await db.query('SELECT * FROM orders WHERE name = $1', [req.query.name]);";
const answer = (text: string) => ({ text: JSON.stringify({ look: [], says: 'Binds the name.', leaves: ['Run the tests of the orders page.'], edits: [{ file: 'src/index.ts', from: 6, to: 6, text }] }) });

/** A clone of the served repository, made without holding this thread: the server that serves it runs on it. */
const cloneTo = (dir: string) => promisify(execFile)('git', ['clone', '-q', git.url, dir]);

const admin = { authorization: `Bearer ${(await signIn('admin', 'fix-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'fix-viewer')).token}` };
let app: FastifyInstance;
let clones = '';
let git: GitServer;
let model: Awaited<ReturnType<typeof scriptedModel>>;
let project = '';
let id = '';

const page = async (of = project, opportunity = id) => (await app.inject({ url: `/api/v1/opportunities/${opportunity}?project=${of}`, headers: admin })).json().data;
const ask = (headers = admin, payload: object = {}, of = project, opportunity = id) => app.inject({ method: 'POST', url: `/api/v1/opportunities/${opportunity}/fix?project=${of}`, headers, payload });
const ended = () => eventually(async () => {
  const { asked: [its] } = (await page()).fixes;
  return its && its.state !== 'writing' ? its : undefined;
}, 'the fix to be written', 60_000);

async function analyze(what: object): Promise<{ project: string; id: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: what });
  expect(res.statusCode, res.body).toBe(202);
  await waitWhile(() => projects.runningAnalysis() !== null || projects.queued() > 0, 'the analysis to finish');
  const its = res.json().project.id as string;
  const all = (await app.inject({ url: `/api/v1/opportunities?limit=200&project=${its}`, headers: admin })).json().data as Array<{ id: string; tags: string[] }>;
  return { project: its, id: all.find((o) => o.tags[0] === 'security.sql-built-from-input')!.id };
}

beforeAll(async () => {
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  // Its own, so that what is left in it is what this server left
  clones = process.env[PRODUCT.setting('CLONE_DIR')] = await mkdtemp(join(tmpdir(), 'fix-clones-'));
  model = await scriptedModel();
  git = await startGitServer(FILES);
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  ({ project, id } = await analyze({ gitUrl: git.url }));
}, 60_000);

afterAll(async () => {
  await app.close();
  await git.close();
  await model.close();
  delete process.env[PRODUCT.setting('CLONE_DIR')];
  await rm(clones, { recursive: true, force: true });
});

describe('a fix asked for on the server', () => {
  it('is written after the answer, proven by the rules, and read on the opportunity with its diff', async () => {
    const before = await page();
    expect(before.fixes).toEqual({ refused: null, refused_of: {}, asked: [], pull_requests: null });
    model.says(answer('  const found = await db.query(`SELECT * FROM orders WHERE id = ${req.query.id}`);'), answer(BOUND));
    const res = await ask();
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json().data).toMatchObject({ finding_id: before.cases[0].finding_id, state: 'writing', asked_by: 'fix-admin', stage: { is: 'reading', answer: 0 }, fix: null, why: null });
    // Asked again while it is written, it is the same one
    expect((await ask()).json().data.asked_at).toBe(res.json().data.asked_at);

    const its = await ended();
    expect(its).toMatchObject({ state: 'written', stage: null, outdated: false, fix: { proven: true, because: [], says: 'Binds the name.', leaves: ['Run the tests of the orders page.'], answers: 2, model: 'scripted' } });
    expect(its.fix.diff).toContain(`+${BOUND}`);
    expect(model.asked).toHaveLength(2);
    expect(model.asked[1]!.messages.at(-1)!.content).toContain('The rule still finds it');
    // What it was written in is gone
    expect(await readdir(clones)).toEqual([]);
  }, 90_000);

  it('is kept without the password that stands beside it, and says that it is then no patch', async () => {
    expect((await page()).fixes.asked[0].fix.applies).toBe(false);
    expect(JSON.stringify(await store.entries('fixes'))).not.toContain(PASSWORD);
  });

  it('names another proven one that is written against the same lines, for only one of them can be made', async () => {
    const [[, kept]] = await store.entries<{ project: string; finding: string; opportunity: string }>('fixes') as [[string, { project: string; finding: string; opportunity: string }]];
    const other = ((await app.inject({ url: `/api/v1/opportunities?limit=200&project=${project}`, headers: admin })).json().data as Array<{ id: string; title: string }>).find((o) => o.id !== id)!;
    const key = `${project}:of-another`;
    try {
      await store.set('fixes', key, { ...kept, finding: 'of-another', opportunity: other.id });
      expect((await page()).fixes.asked).toEqual([expect.objectContaining({ meets: [{ opportunity: other.id, title: other.title, finding_id: 'of-another', files: ['src/index.ts'] }] })]);
      // One of an opportunity the project no longer has is nobody's to make
      await store.set('fixes', key, { ...kept, finding: 'of-another', opportunity: 'gone' });
      expect((await page()).fixes.asked[0].meets).toEqual([]);
    } finally {
      await store.delete('fixes', key);
    }
  });

  it('applies to the repository it was written for', async () => {
    await git.commit({ 'src/index.ts': FILES['src/index.ts'].replace(`'${PASSWORD}'`, 'process.env.PGPASSWORD') }, 'The password is in the environment');
    await analyze({ gitUrl: git.url });
    // The one written before is of the commit before
    expect((await page()).fixes.asked[0]).toMatchObject({ outdated: true });
    model.says(answer(BOUND));
    await ask();
    const its = await ended();
    expect(its).toMatchObject({ outdated: false, fix: { proven: true, applies: true } });
    const dir = await mkdtemp(join(tmpdir(), 'apply-'));
    try {
      await cloneTo(dir);
      execFileSync('git', ['apply', '--check'], { cwd: dir, input: its.fix.diff });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('that no answer holds is kept as unproven, with why', async () => {
    model.says(...Array.from({ length: 3 }, () => answer('  const found = await db.query(')));
    expect((await ask()).statusCode).toBe(202);
    expect(await ended()).toMatchObject({ state: 'written', fix: { proven: false, because: ['src/index.ts no longer parses.'], answers: 3 } });
  }, 60_000);

  it('that the model cannot be asked for has failed, saying so', async () => {
    model.says({ status: 401 });
    expect((await ask()).statusCode).toBe(202);
    const its = await ended();
    expect(its).toMatchObject({ state: 'failed', fix: null });
    expect(its.why).toMatch(/refused by the script\.$/);
  }, 60_000);

  it('ends when it is told to, and one a stopped server left is closed', async () => {
    model.says('nothing yet');
    await ask();
    await waitWhile(() => model.asked.length === 0, 'the model to be asked');
    expect((await page()).fixes.asked[0]).toMatchObject({ state: 'writing', stage: { is: 'writing', answer: 1 } });
    stopFixes('The server stopped.');
    expect(await ended()).toMatchObject({ state: 'failed', why: 'The server stopped.' });

    const [[key, kept]] = await store.entries<Record<string, unknown>>('fixes') as [[string, Record<string, unknown>]];
    await store.set('fixes', key, { ...kept, state: 'writing', instance: 'another' });
    expect(await closeInterruptedFixes(() => true, 'Interrupted.')).toBe(0);
    expect(await closeInterruptedFixes(() => false, 'Interrupted.')).toBe(1);
    expect((await page()).fixes.asked[0]).toMatchObject({ state: 'failed', why: 'Interrupted.' });
  }, 60_000);
});

describe('a coding agent', () => {
  it('asks for one through its tool, and reads it on the case it is of', async () => {
    const call = async (name: string, args: object) => {
      const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...admin, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { project, ...args } } } });
      return JSON.parse(JSON.parse(/^data: (.*)$/m.exec(res.body)![1]!).result.content[0].text);
    };
    const { cases: [its] } = await call('get_opportunity', { id });
    model.says(answer(BOUND));
    expect(await call('write_fix', { id, finding_id: its.finding_id })).toMatchObject({ finding_id: its.finding_id, state: 'writing' });
    await ended();
    const { cases: [after] } = await call('get_opportunity', { id });
    expect(after.fix).toMatchObject({ state: 'written', fix: { proven: true, says: 'Binds the name.' } });
  }, 60_000);
});

describe('no fix is written', () => {
  it('for a viewer, of what is not there, or of a project no model may read', async () => {
    expect((await ask(viewer)).statusCode).toBe(403);
    expect((await ask(admin, { finding_id: 'nothing' })).json()).toMatchObject({ code: 'UNKNOWN_FINDING' });
    expect((await ask(admin, {}, project, 'nothing')).statusCode).toBe(404);
    const chosen = (reads: boolean) => app.inject({ method: 'PUT', url: `/api/v1/projects/${project}`, headers: admin, payload: { modelReads: reads } });
    expect((await chosen(false)).statusCode).toBe(200);
    const refused = await ask();
    expect([refused.statusCode, refused.json().code]).toEqual([409, 'NOT_FOR_MODELS']);
    expect((await page()).fixes.refused).toMatch(/^No model may read /);
    await chosen(true);
  });

  it('without a model, which its page says', async () => {
    const key = process.env[PRODUCT.setting('LLM_API_KEY')];
    delete process.env[PRODUCT.setting('LLM_API_KEY')];
    try {
      expect((await ask()).json()).toMatchObject({ code: 'NO_MODEL' });
      expect((await page()).fixes.refused).toMatch(/^No language model is configured/);
    } finally {
      process.env[PRODUCT.setting('LLM_API_KEY')] = key;
    }
  });
});

describe('a project in a directory of this machine', () => {
  it('has its fixes written beside it: nothing of the directory changes, and they go with the project', async () => {
    const top = await mkdtemp(join(tmpdir(), 'local-'));
    try {
      await cloneTo(join(top, 'repo'));
      const repo = join(top, 'repo');
      const run = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', stdio: 'pipe' });
      await cp(join(repo, 'src'), join(repo, 'apps/shop/src'), { recursive: true });
      await cp(join(repo, 'package.json'), join(repo, 'apps/shop/package.json'));
      run('add', '--all');
      run('commit', '-q', '-m', 'a shop of its own');
      const local = await analyze({ path: join(repo, 'apps/shop') });
      model.says(answer(BOUND));
      expect((await ask(admin, {}, local.project, local.id)).statusCode).toBe(202);
      const its = await eventually(async () => (await page(local.project, local.id)).fixes.asked.find((f: { state: string }) => f.state !== 'writing'), 'the fix', 60_000);
      expect(its).toMatchObject({ state: 'written', fix: { proven: true } });
      expect(its.fix.diff).toContain('+++ b/src/index.ts');
      expect(run('status', '--porcelain')).toBe('');
      expect(run('worktree', 'list').trim().split('\n')).toHaveLength(1);
      await app.inject({ method: 'DELETE', url: `/api/v1/projects/${local.project}`, headers: admin });
      expect((await store.entries('fixes')).filter(([key]) => key.startsWith(local.project))).toEqual([]);
    } finally {
      await rm(top, { recursive: true, force: true });
    }
  }, 90_000);
});
