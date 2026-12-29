/**
 * The lookup of known vulnerabilities through the real server and engine: an
 * admin's setting asks for it in every analysis, the analysis says what was
 * asked and reports what was found, and the rule is marked as one that runs
 * when asked for. Only the advisory database is replaced: `fetch` answers as
 * osv.dev's API documents, the network boundary.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Finding } from '#core';
import { createServer } from '../index.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let dir = '';
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'vulns-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'vulns-analyst')).token}` };
const asked: string[] = [];

const ADVISORY = {
  id: 'GHSA-35jh-r3h4-6jhm',
  aliases: ['CVE-2021-23337'],
  summary: 'Command Injection in lodash',
  database_specific: { severity: 'HIGH' },
  affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
};

const osv = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith('https://api.osv.dev/')) return new Response('not the advisory database', { status: 404 });
  if (url.endsWith('/v1/querybatch')) {
    const queries = (JSON.parse(String(init?.body)) as { queries: Array<{ package: { name: string }; version: string }> }).queries;
    asked.push(...queries.map((q) => `${q.package.name}@${q.version}`));
    return Response.json({ results: queries.map((q) => (q.package.name === 'lodash' && q.version === '4.17.20' ? { vulns: [{ id: ADVISORY.id, modified: '2026-01-01T00:00:00Z' }] } : {})) });
  }
  return Response.json(ADVISORY);
}) as typeof fetch;

const get = async (url: string, headers = admin) => app.inject({ method: 'GET', url, headers });

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { path: dir, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  projectId = (res.json().project as { id: string }).id;
  await eventually(async () => {
    const s = (await get(`/api/v1/analysis/status?project=${projectId}`)).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

const coverage = async () => (await get(`/api/v1/health-score?project=${projectId}`)).json().data.coverage as { complete: boolean; rules: { run: number; total: number }; asked: string[]; summary: string };
const known = async (): Promise<Finding[]> => ((await get(`/api/v1/findings?limit=200&project=${projectId}`)).json().data as Finding[])
  .filter((f) => f.metadata?.['rule_id'] === 'dependency.known-vulnerability');

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vulns-server-'));
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', private: true, dependencies: { lodash: '^4.17.20' } }, null, 2));
  await writeFile(join(dir, 'package-lock.json'), JSON.stringify({
    name: 'shop', lockfileVersion: 3,
    packages: { '': { name: 'shop', version: '1.0.0' }, 'node_modules/lodash': { version: '4.17.20' }, 'node_modules/ms': { version: '2.1.3' } },
  }, null, 2));
  await writeFile(join(dir, 'src', 'index.ts'), "import { template } from 'lodash';\nexport const page = (name: string): string => template('<%= name %>')({ name });\n");
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: a shop'], { cwd: dir, env });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  vi.stubGlobal('fetch', osv);
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload: { lookup_vulnerabilities: false } });
  await app.close();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
  delete process.env[PRODUCT.setting('ALLOWED_PATHS')];
});

describe('the lookup of known vulnerabilities on a server', () => {
  it('is off until an admin turns it on: an analysis asks nothing and is complete without the rule', async () => {
    expect((await get('/api/v1/config')).json().data.vulnerabilities).toEqual({ source: 'osv.dev', lookup_by_default: false });
    await analyze();
    expect(asked).toEqual([]);
    const checked = await coverage();
    expect(checked).toMatchObject({ complete: true, asked: [] });
    expect(checked.rules.run).toBe(checked.rules.total);
    expect(await known()).toEqual([]);
  });

  it('marks the rule as one that runs when asked for', async () => {
    const rules = (await get('/api/v1/rules')).json().data as Array<{ id: string; when_asked: boolean }>;
    expect(rules.filter((r) => r.when_asked).map((r) => r.id)).toEqual(['dependency.known-vulnerability']);
  });

  it('says of each rule which languages it reads, or that it reads the repository', async () => {
    const rules = new Map(((await get('/api/v1/rules')).json().data as Array<{ id: string; languages: string[] | null }>).map((r) => [r.id, r.languages]));
    expect(rules.get('security.sql-built-from-input')).toEqual(['TypeScript', 'JavaScript', 'Python', 'Go']);
    expect(rules.get('ux.image-without-alt')).toEqual(['TypeScript', 'JavaScript']);
    expect(rules.get('security.unpinned-ci-actions')).toBeNull();
  });

  it('is an admin\'s to turn on', async () => {
    const refused = await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: analyst, payload: { lookup_vulnerabilities: true } });
    expect(refused.statusCode).toBe(403);
    const wrong = await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload: { lookup_vulnerabilities: 'yes' } });
    expect(wrong.statusCode).toBe(400);
    const set = await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload: { lookup_vulnerabilities: true } });
    expect(set.statusCode, set.body).toBe(200);
    expect((await get('/api/v1/config')).json().data.vulnerabilities).toEqual({ source: 'osv.dev', lookup_by_default: true });
  });

  it('then asks in every analysis, says what was asked, and reports what is found', async () => {
    const before = await coverage();
    await analyze();
    expect(asked).toEqual(['lodash@4.17.20', 'ms@2.1.3', 'lodash@4.17.21']);
    const checked = await coverage();
    expect(checked.asked).toEqual(['osv.dev was asked about 2 installed package versions: 1 has known vulnerabilities.']);
    expect(checked).toMatchObject({ complete: true, rules: { run: before.rules.total + 1, total: before.rules.total + 1 } });
    expect(checked.summary).toBe(`All ${before.rules.total + 1} rules ran. osv.dev was asked about 2 installed package versions: 1 has known vulnerabilities.`);
    const [found, ...others] = await known();
    expect(others).toEqual([]);
    expect(found).toMatchObject({ severity: 'high', locations: [{ file: 'package.json', start_line: 6 }] });
    expect(found!.metadata?.['data']).toMatchObject({ package: 'lodash', version: '4.17.20', reach: 'product', fixed_in: '4.17.21', imported_in: ['src/index.ts'], advisories: [{ id: 'GHSA-35jh-r3h4-6jhm', aliases: ['CVE-2021-23337'], severity: 'high' }] });
  });

  it('is one of the fields a person sets on a project, and an analysis keeps every one of them', async () => {
    // Every field the update takes, from the route's own description, but the two that cannot change once analyzed (the repository moves, the branch is another project)
    const spec = (await get('/api/v1/openapi.json')).json() as { paths: Record<string, { put?: { requestBody?: { content: Record<string, { schema: { properties: Record<string, unknown> } }> } } }> };
    const fields = Object.keys(spec.paths['/api/v1/projects/{id}']!.put!.requestBody!.content['application/json']!.schema.properties).filter((f) => f !== 'repository' && f !== 'branch');
    const values: Record<string, unknown> = { name: 'Shop, renamed', slug: 'shop-renamed', description: 'Set by a person', lookupVulnerabilities: false, modelReads: false, explained: false, keepCurrent: false };
    expect(fields.sort()).toEqual(Object.keys(values).sort());
    const set = await app.inject({ method: 'PUT', url: `/api/v1/projects/${projectId}`, headers: admin, payload: values });
    expect(set.statusCode, set.body).toBe(200);
    await analyze();
    const after = (await get(`/api/v1/projects/${projectId}`)).json().data as Record<string, unknown>;
    for (const f of fields) expect(after[f], f).toEqual(values[f]);
  });

  it('is not asked for a project an admin says never, whatever the workspace\'s setting', async () => {
    const put = (lookupVulnerabilities: boolean | null, headers = admin) =>
      app.inject({ method: 'PUT', url: `/api/v1/projects/${projectId}`, headers, payload: { lookupVulnerabilities } });
    const refused = await put(false, analyst);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().message).toBe('Only an admin decides what of a project is sent outside the server.');
    expect((await put(false)).json().data.lookupVulnerabilities).toBe(false);
    asked.length = 0;
    await analyze();
    // The workspace's setting is on; this project's choice wins: nothing was sent
    expect(asked).toEqual([]);
    expect((await coverage()).asked).toEqual([]);
    // The choice is the project's, not the analysis's: it outlives the analysis, so the next one honours it too
    expect((await get(`/api/v1/projects/${projectId}`)).json().data.lookupVulnerabilities).toBe(false);
    await analyze();
    expect(asked).toEqual([]);
    // Following again, the workspace's setting applies
    expect((await put(null)).json().data.lookupVulnerabilities).toBeNull();
    await analyze();
    expect(asked).toEqual(['lodash@4.17.20', 'ms@2.1.3', 'lodash@4.17.21']);
  });
});
