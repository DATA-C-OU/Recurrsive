/**
 * What an analysis checked, on the real server and engine (no mocks): a full
 * analysis says every rule ran and scores every dimension; one limited to an
 * analyzer scores only the dimensions whose rules ran and says the others
 * were not measured, on every surface that shows a score (health, timeline,
 * export).
 */

import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS, standingRules } from '#analyzers';

import { CATEGORY_DIMENSION, dimensionScore, FINDINGS_FILTERS, findingsCounted, findingsWhere, rulesFound } from '#engine';
import { createServer } from '../index.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
// the rules of an analysis that asks for nothing beyond the repository
const ALL_RULES = standingRules().length;
const SECURITY_RULES = ANALYZER_DEFINITIONS.find((a) => a.id === 'security')!.rules.length;

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'coverage-admin')).token}` };

async function analyze(payload: Record<string, unknown>): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir, ...payload } });
  expect(res.statusCode, res.body).toBe(202);
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

async function get<T>(url: string): Promise<T> {
  const res = await app.inject({ method: 'GET', url, headers: auth });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data as T;
}

async function exportMarkdown(): Promise<string> {
  const report = await app.inject({ method: 'GET', url: '/api/v1/reports/markdown', headers: auth });
  expect(report.statusCode, report.body).toBe(200);
  return report.body;
}

type Coverage = { recorded: boolean; complete: boolean | null; conclusive: boolean | null; rules: { run: number; total: number } | null; not_run: string[]; unreadable: { count: number; files: Array<{ file: string; reason: string }> } | null; product_lines: number | null; summary: string };
type Health = { overall_health: number; size: number; dimensions: Record<string, number | null>; dimension_details: Array<{ dimension: string; score: number | null; rules: { run: number; total: number }; evidence: string[] }>; coverage: Coverage };
type Timeline = { snapshots: Array<{ maturity_scores: Array<{ dimension: string; score: number | null }>; coverage: Coverage }>; trends: Array<{ dimension: string; data_points: unknown[] }> };

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'coverage-'));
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

describe('what an analysis checked', () => {
  it('a full analysis says every rule ran and scores every dimension', async () => {
    await analyze({ include_reasoning: false });
    const health = await get<Health>('/api/v1/health-score');
    expect(health.coverage).toEqual({
      recorded: true, complete: true, conclusive: true, rules: { run: ALL_RULES, total: ALL_RULES },
      failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], not_assessed: [], code: { files: expect.any(Number), read: expect.any(Number), unread: {} }, unreadable: null, product_lines: expect.any(Number),
      // the lookup of known vulnerabilities is off unless a workspace or a project turns it on: its rule is named, not passed over
      not_asked: [{ rule_id: 'dependency.known-vulnerability', need_id: 'vulnerabilities.lookup', reason: 'the lookup of known vulnerabilities was not asked for' }],
      summary: `All ${ALL_RULES} rules ran. 1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.`,
    });
    expect(Object.values(health.dimensions).every((s) => typeof s === 'number')).toBe(true);
    // The sample app is far below the 20,000 lines the scale is set for: its points are counted whole, and every point is on one scale
    expect(health.coverage.product_lines).toBeGreaterThan(0);
    expect(health.size).toBe(1);
    expect((await get<Array<{ same_scale: boolean }>>('/api/v1/health-score/history')).every((p) => p.same_scale)).toBe(true);

    // A dimension's score leads to what it counts: the findings it lists are the ones its score is computed from
    for (const [dimension, score] of Object.entries(health.dimensions)) {
      const res = await app.inject({ method: 'GET', url: `/api/v1/findings?dimension=${dimension}&limit=500`, headers: auth });
      const listed = res.json() as { total: number; data: Array<{ category: string }> };
      expect(listed.data.every((f) => CATEGORY_DIMENSION[f.category] === dimension), dimension).toBe(true);
      expect(dimensionScore(listed.total), dimension).toBe(score);
    }
  });

  it('lists findings by the one filter every surface has: each name narrows it as the engine does, and the summary names the rules to ask by', async () => {
    await analyze({ include_reasoning: false });
    type Listed = { total: number; data: Array<Parameters<typeof findingsWhere>[0][number]> };
    const listed = async (query: string): Promise<Listed> => {
      const res = await app.inject({ method: 'GET', url: `/api/v1/findings?limit=500${query}`, headers: auth });
      expect(res.statusCode, query).toBe(200);
      return res.json() as Listed;
    };
    const all = (await listed('')).data;
    expect(all.length).toBeGreaterThan(3);

    // Each name the filter has, asked with what one real finding has: the route answers what the engine's filter leaves
    const one = all.find((f) => f.locations.length > 0)!;
    const asked: Record<(typeof FINDINGS_FILTERS)[number], string> = {
      severity: one.severity, category: one.category, dimension: CATEGORY_DIMENSION[one.category]!, analyzer: one.analyzer_id,
      rule: String(one.metadata?.['rule_id']), path: one.locations[0]!.file,
    };
    for (const name of FINDINGS_FILTERS) {
      const answer = await listed(`&${name}=${encodeURIComponent(asked[name])}`);
      expect(answer.data.map((f) => f.id), name).toEqual(findingsWhere(all, { [name]: asked[name] }).map((f) => f.id));
      expect(answer.total, name).toBeGreaterThan(0);
    }
    // A directory, in another letter case: what was found under it
    const directory = one.locations[0]!.file.split('/').slice(0, -1).join('/');
    if (directory) expect((await listed(`&path=${encodeURIComponent(directory.toUpperCase())}`)).data.map((f) => f.id)).toEqual(findingsWhere(all, { path: directory }).map((f) => f.id));
    expect((await listed('&path=no/such/place')).total).toBe(0);
    // A name the filter does not have is refused, never ignored
    expect((await app.inject({ method: 'GET', url: '/api/v1/findings?where=src', headers: auth })).statusCode).toBe(400);

    // The summary names the rules that found something: each can be asked for, and together they are every finding
    const summary = await get<{ total: number; by_rule: ReturnType<typeof rulesFound> }>('/api/v1/findings/summary');
    expect(summary.by_rule).toEqual(rulesFound(all));
    expect(summary.by_rule.reduce((n, r) => n + r.findings, 0)).toBe(summary.total);
    for (const r of summary.by_rule.slice(0, 3)) expect((await listed(`&rule=${encodeURIComponent(r.rule)}`)).total, r.rule).toBe(r.findings);

    // The counts are asked by the listing's own filter, by each of its names: what stands beside a list is the list's
    expect(await get('/api/v1/findings/summary')).toEqual(findingsCounted(all));
    for (const name of FINDINGS_FILTERS) {
      const counted = await get<ReturnType<typeof findingsCounted>>(`/api/v1/findings/summary?${name}=${encodeURIComponent(asked[name])}`);
      expect(counted, name).toEqual(findingsCounted(all, { [name]: asked[name] }));
      expect(counted.total, name).toBe((await listed(`&${name}=${encodeURIComponent(asked[name])}`)).total);
    }
    const both = await get<ReturnType<typeof findingsCounted>>(`/api/v1/findings/summary?path=${encodeURIComponent(asked.path)}&severity=${asked.severity}`);
    expect(both).toEqual(findingsCounted(all, { path: asked.path, severity: asked.severity }));
    // the other severities found there stay offered
    expect(both.by_severity).toEqual(findingsCounted(all, { path: asked.path }).by_severity);
    expect((await app.inject({ method: 'GET', url: '/api/v1/findings/summary?where=src', headers: auth })).statusCode).toBe(400);
  });

  it('an analysis limited to one analyzer scores only what it measured and says the rest was not', async () => {
    await analyze({ include_reasoning: false, analyzers: ['security'] });
    const health = await get<Health>('/api/v1/health-score');
    expect(health.coverage).toMatchObject({ recorded: true, complete: false, conclusive: true, rules: { run: SECURITY_RULES, total: ALL_RULES } });
    expect(health.coverage.not_run).toContain('ai');
    expect(health.coverage.summary).toMatch(new RegExp(`^${SECURITY_RULES} of ${ALL_RULES} rules ran; left out: `));

    // Security was measured; a dimension with no security rule was not, and is null rather than 100
    expect(typeof health.dimensions['security']).toBe('number');
    const unmeasured = health.dimension_details.filter((d) => d.rules.run === 0);
    expect(unmeasured.length).toBeGreaterThan(0);
    for (const d of unmeasured) {
      expect(health.dimensions[d.dimension]).toBeNull();
      expect(d.score).toBeNull();
      expect(d.evidence[0]).toMatch(/^Not measured: no rule of \w+ ran in this analysis \(it has \d+ rules?\)$/);
    }

    // The timeline keeps both runs as they were: the second scores only what it measured,
    // and an unmeasured dimension's line has no point for it
    const timeline = await get<Timeline>('/api/v1/timeline');
    const [first, second] = timeline.snapshots.slice(-2);
    expect(first!.coverage.complete).toBe(true);
    expect(second!.coverage).toMatchObject({ complete: false, rules: { run: SECURITY_RULES, total: ALL_RULES } });
    const dim = unmeasured[0]!.dimension;
    expect(first!.maturity_scores.find((m) => m.dimension === dim)!.score).toEqual(expect.any(Number));
    expect(second!.maturity_scores.find((m) => m.dimension === dim)!.score).toBeNull();
    expect(timeline.trends.find((t) => t.dimension === dim)!.data_points).toHaveLength(timeline.snapshots.length - 1);

    // An export says it too
    const markdown = await exportMarkdown();
    expect(markdown).toContain(health.coverage.summary);
    expect(markdown).toContain(`| ${dim} | not measured |`);
  });

  it('a file that could not be read is named with why, in the health and in the report', async () => {
    const deep = join(dir, 'src', 'deep.ts');
    await writeFile(deep, `export const deep = ${'['.repeat(600)}1${']'.repeat(600)};\n`);
    await analyze({ include_reasoning: false });
    const { coverage } = await get<Health>('/api/v1/health-score');
    const reason = 'its code is nested more than 500 levels deep';
    expect(coverage.unreadable).toEqual({ count: 1, files: [{ file: 'src/deep.ts', reason }] });
    expect(coverage.summary).toContain(`1 file could not be read: src/deep.ts (${reason})`);
    expect(await exportMarkdown()).toContain(`src/deep.ts (${reason})`);
    await rm(deep);
  });
});
