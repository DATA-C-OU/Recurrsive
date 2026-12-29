/**
 * The server shows the code a result points at, and keeps it only while it
 * may: a finding and an opportunity come with their lines, turning the
 * setting off deletes every line kept, and a deleted project leaves none.
 * Real server, real analyses.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Finding, KeptCode, Opportunity, PlaceWithCode } from '#core';
import type { OpportunityCases } from '#opportunities';
import { createServer } from '../index.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
let app: FastifyInstance;
let base = '';
let id = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'kept-code-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'kept-code-analyst')).token}` };

async function analyze(): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: join(base, 'app'), include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  const project = res.json().project.id as string;
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${project}`, headers: admin })).json().data;
    if (s.phase === 'error') throw new Error(s.error);
    return s.phase === 'complete' && !s.running ? true : undefined;
  }, 'the analysis to finish');
  return project;
}

const get = async <T>(path: string): Promise<T> => {
  const res = await app.inject({ method: 'GET', url: `/api/v1${path}${path.includes('?') ? '&' : '?'}project=${id}`, headers: analyst });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data as T;
};
type InFull = Opportunity & OpportunityCases & { fix: { prompt: string; github: string | null } | null };
const sql = async (): Promise<InFull> => {
  const list = await get<Opportunity[]>('/opportunities?limit=500');
  return get<InFull>(`/opportunities/${list.find((o) => o.tags?.[0] === 'security.sql-built-from-input')!.id}`);
};
const setKeep = (keep: boolean, headers = admin) => app.inject({ method: 'PATCH', url: '/api/v1/config', headers, payload: { keep_code: keep } });
const stored = async (): Promise<Array<{ code: KeptCode }>> => store.all<{ code: KeptCode }>('analysis_code');

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'server-code-'));
  await cp(FIXTURE, join(base, 'app'), { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  id = await analyze();
});

afterAll(async () => {
  await setKeep(true);
  await app.close();
  await rm(base, { recursive: true, force: true });
});

describe('the code of a result', () => {
  it('comes with one opportunity, case by case, and with one finding; a list of either has none', async () => {
    const o = await sql();
    expect(o.case_count).toBe(o.cases.length);
    expect(o.code_note).toBeNull();
    const place = o.cases[0]!.locations[0]!;
    const marked = place.code!.lines.find((l) => l.n === place.start_line)!;
    expect(marked.text).toMatch(/query/);

    const finding = await get<Finding & { locations: PlaceWithCode[]; code_note: string | null }>(`/findings/${o.cases[0]!.finding_id}`);
    expect(finding.locations[0]!.code).toEqual(place.code);
    expect(finding.code_note).toBeNull();

    const lists = JSON.stringify([await get('/findings?limit=500'), await get('/opportunities?limit=500')]);
    expect(lists).not.toContain('"code":{');
    expect(lists).not.toContain('"cases"');
  });

  it('is named, not carried, in what hands the opportunity to a coding agent; a closed one has none', async () => {
    const o = await sql();
    const place = o.cases[0]!.locations[0]!;
    expect(o.fix!.github).toBeNull(); // a directory of the server's
    expect(o.fix!.prompt).toContain(`- ${place.file}:${place.start_line}: ${o.cases[0]!.statement}`);
    expect(o.fix!.prompt).not.toContain(place.code!.lines.map((l) => l.text).join('\n'));
    const decide = (status: string) => app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${o.id}?project=${id}`, headers: analyst, payload: { status } });
    expect((await decide('rejected')).json().data.fix).toBeNull();
    expect((await decide('proposed')).json().data.fix).toEqual(o.fix);
  });

  it('stays with an opportunity when it is decided on', async () => {
    const o = await sql();
    const res = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${o.id}?project=${id}`, headers: analyst, payload: { status: 'accepted' } });
    expect(res.json().data).toMatchObject({ status: 'accepted', case_count: o.case_count, cases: o.cases });
  });

  it('is in the project\'s report', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/reports/markdown?project=${id}`, headers: analyst });
    expect(res.body).toContain('**What is wrong**');
    expect(res.body).toMatch(/\n```\n +\d+ \| /);
  });

  it('is deleted at once when an admin turns it off, says so, and is kept again from the next analysis once it is on', async () => {
    expect((await setKeep(false, analyst)).statusCode).toBe(403);
    expect((await stored()).some((s) => Object.keys(s.code.files).length > 0)).toBe(true);

    expect((await setKeep(false)).statusCode).toBe(200);
    expect((await stored()).every((s) => Object.keys(s.code.files).length === 0)).toBe(true);
    const without = await sql();
    expect(without.cases[0]!.locations[0]!.code).toBeUndefined();
    expect(without.code_note).toMatch(/on this server/);

    await analyze();
    expect((await stored()).every((s) => Object.keys(s.code.files).length === 0)).toBe(true);

    expect((await setKeep(true)).statusCode).toBe(200);
    const config = (await app.inject({ method: 'GET', url: '/api/v1/config', headers: analyst })).json().data;
    expect(config.code).toEqual({ kept: true });
    await analyze();
    expect((await sql()).cases[0]!.locations[0]!.code).toBeDefined();
  });

  it('of an analysis from before it was kept is said to be missing, not empty', async () => {
    for (const [key] of await store.entries('analysis_code')) await store.delete('analysis_code', key);
    expect((await sql()).code_note).toMatch(/Analyze again/);
  });

  it('goes with its project', async () => {
    await analyze();
    expect(await stored()).not.toHaveLength(0);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/projects/${id}`, headers: admin })).statusCode).toBe(204);
    expect(await stored()).toHaveLength(0);
  });
});
