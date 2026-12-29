/**
 * The one report on the real server and engine (no mocks): the reports
 * route, a Markdown export and a SARIF export of the same analysis say the
 * same things, decisions included.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

import { createServer } from '../index.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'reports-admin')).token}` };

async function get(url: string) {
  return app.inject({ method: 'GET', url, headers: auth });
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'reports-'));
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
  // A repository with one commit: the rules that read the git history then have one to read
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: seed deterministic fixture'], { cwd: dir, env: gitEnv });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  await eventually(async () => {
    const s = (await get('/api/v1/analysis/status')).json().data;
    if (s.phase === 'complete' && !s.running) return true;
  }, 'the analysis to finish');
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('the report of an analysis', () => {
  it('says the same in every format, with decisions as they are now', async () => {
    // A decision: the rejected opportunity leaves the open list and is counted apart
    const opportunities = (await get('/api/v1/opportunities?limit=200')).json().data as Array<{ id: string; status: string }>;
    const rejected = opportunities[0]!;
    const patch = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${rejected.id}`, headers: auth, payload: { status: 'rejected', reason: 'not here', false_positive: false } });
    expect(patch.statusCode, patch.body).toBe(200);

    const markdown = await get('/api/v1/reports/markdown');
    expect(markdown.statusCode).toBe(200);
    expect(markdown.headers['content-type']).toContain('text/markdown');
    expect(markdown.headers['content-disposition']).toMatch(new RegExp(`filename="${PRODUCT.id}-.+\\.md"`));
    expect(markdown.body).toMatch(new RegExp(`^# ${PRODUCT.name} report: `));
    expect(markdown.body).toContain('All ');
    expect(markdown.body).toContain('Closed, not listed: 1 rejected.');

    const json = JSON.parse((await get('/api/v1/reports/json')).body) as { opportunities: { open: Array<{ id: string }>; closed: { rejected: number } } };
    expect(json.opportunities.closed.rejected).toBe(1);
    expect(json.opportunities.open.some((o) => o.id === rejected.id)).toBe(false);
    expect(json.opportunities.open).toHaveLength(opportunities.length - 1);

    const sarif = JSON.parse((await get('/api/v1/reports/sarif')).body) as { runs: Array<{ results: Array<{ properties: { opportunityId: string } }> }> };
    const ids = [...new Set(sarif.runs[0]!.results.map((r) => r.properties.opportunityId))];
    expect(ids).toEqual(json.opportunities.open.map((o) => o.id));

    const html = await get('/api/v1/reports/html');
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.body).toContain('Closed, not listed: 1 rejected.');
  });

  it('is served by one route: no second way to get a report remains', async () => {
    for (const url of ['/api/v1/export/history', '/api/v1/export/findings/markdown', '/api/v1/export/report', '/api/v1/opportunities/export/markdown']) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
    const made = await app.inject({ method: 'POST', url: '/api/v1/export', headers: auth, payload: { format: 'markdown', scope: 'all' } });
    expect(made.statusCode).toBe(404);
  });

  it('refuses a format that is not one of the report\'s, naming them', async () => {
    const csv = await get('/api/v1/reports/csv');
    expect(csv.statusCode).toBe(400);
    expect(csv.json().supported_formats).toEqual(['markdown', 'html', 'json', 'sarif']);
  });
});
