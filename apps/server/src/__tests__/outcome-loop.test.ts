/**
 * The core loop on the real server and engine (no mocks):
 * analyze → decide → fix → re-analyze → outcome verified; plus rule config.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const ctx = vi.hoisted(() => ({ dir: '' }));

import { createServer } from '../index.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
const auth = { authorization: `Bearer ${(await signIn('admin', 'loop-admin')).token}` };

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: ctx.dir } });
  expect(res.statusCode, res.body).toBe(202);
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
}

async function opportunities(): Promise<Array<{ id: string; status: string; tags: string[]; actual_impact?: { summary: string } }>> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/opportunities?limit=200', headers: auth });
  expect(res.statusCode, res.body).toBe(200);
  const body = res.json();
  return (Array.isArray(body.data) ? body.data : body.data.opportunities) as never;
}

beforeAll(async () => {
  ctx.dir = await mkdtemp(join(tmpdir(), 'loop-'));
  await cp(FIXTURE, ctx.dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(ctx.dir, { recursive: true, force: true });
});

describe('outcome verification loop', () => {
  it('validates an implemented opportunity once the fix removes every occurrence', async () => {
    await analyze();
    const before = await opportunities();
    const target = before.find((o) => o.tags.includes('security.insecure-random-token'));
    expect(target).toBeDefined();

    for (const status of ['accepted', 'in_progress', 'implemented']) {
      const r = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${target!.id}`, headers: auth, payload: { status, reason: 'fixing token generation' } });
      expect(r.statusCode, r.body).toBe(200);
    }

    // Fix the code: use crypto instead of Math.random()
    const file = join(ctx.dir, 'src/server.ts');
    const src = await readFile(file, 'utf8');
    await writeFile(file, src.replace("export const token = Math.random().toString(36);", "export const token = crypto.randomUUID();"));

    await analyze();
    const after = await opportunities();
    const verified = after.find((o) => o.id === target!.id);
    expect(verified?.status).toBe('validated');
    expect(verified?.actual_impact?.summary).toMatch(/1 → 0/);

    const outcomes = (await app.inject({ method: 'GET', url: '/api/v1/outcomes', headers: auth })).json().data as Array<{ kind: string; opportunityId: string }>;
    expect(outcomes.some((o) => o.kind === 'validated' && o.opportunityId === target!.id)).toBe(true);

    // other decisions survive re-analysis untouched
    expect(after.filter((o) => o.id !== target!.id).every((o) => o.status === 'proposed')).toBe(true);
  });

  it('records both analyses and the verified fix on the timeline, from history only', async () => {
    const timeline = (await app.inject({ method: 'GET', url: '/api/v1/timeline', headers: auth })).json().data as {
      snapshots: Array<{ overall_health: number | null; finding_count: number; maturity_scores: Array<{ dimension: string; score: number | null; findings: number }>; changes: { validated: number } }>;
      trends: Array<{ dimension: string; data_points: unknown[] }>;
      events: Array<{ type: string; title: string }>;
    };
    expect(timeline.snapshots).toHaveLength(2);
    const [first, second] = timeline.snapshots;
    expect(second!.finding_count).toBe(first!.finding_count - 1);
    // The fix took one finding out of the security dimension: that dimension's score rises. The overall index is a
    // rounded number over every finding: one medium finding fewer never lowers it, and does not always raise it.
    const security = (snapshot: typeof first) => snapshot!.maturity_scores.find((m) => m.dimension === 'security')!;
    expect(security(second).findings).toBe(security(first).findings - 1);
    expect(security(second).score!).toBeGreaterThan(security(first).score!);
    expect(second!.overall_health!).toBeGreaterThanOrEqual(first!.overall_health!);
    expect(second!.changes.validated).toBe(1);
    expect(first!.maturity_scores).toHaveLength(9);
    expect(timeline.trends.find((t) => t.dimension === 'overall_health')?.data_points).toHaveLength(2);
    expect(timeline.events.filter((e) => e.type === 'analysis')).toHaveLength(2);
    expect(timeline.events.filter((e) => e.type === 'fix_verified')).toEqual([expect.objectContaining({ title: expect.stringMatching(/^Fix verified: /) })]);

    // One kind of event is asked for alone, with how many there are of each whatever is asked
    const asked = async (query: string) => (await app.inject({ method: 'GET', url: `/api/v1/timeline/events${query}`, headers: auth })).json() as { data: Array<{ type: string }>; total: number; by_type: Record<string, number> };
    const [every, fixes] = [await asked(''), await asked('?type=fix_verified')];
    expect([fixes.total, fixes.data.map((e) => e.type)]).toEqual([1, ['fix_verified']]);
    expect(fixes.by_type).toEqual(every.by_type);
    expect(every.by_type).toMatchObject({ analysis: 2, fix_verified: 1, regression: 0 });
    expect(Object.values(every.by_type).reduce((n, c) => n + c, 0)).toBe(every.total);
    expect((await app.inject({ method: 'GET', url: '/api/v1/timeline/events?type=nothing', headers: auth })).statusCode).toBe(400);

    // The health score reported for the latest run is the one on the timeline
    const health = (await app.inject({ method: 'GET', url: '/api/v1/health-score', headers: auth })).json().data;
    expect(health.overall).toBe(second!.overall_health);
    expect(health.previous_score).toBe(first!.overall_health);
  });

  it('registers the analyzed repository as a project with detected language and score', async () => {
    const list = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: auth })).json().data as Array<{ repository: string; language: string | null; healthScore: number | null; lastAnalysis: string | null; frameworks: string[] }>;
    const mine = list.filter((p) => p.repository === ctx.dir);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ language: 'typescript' });
    expect(typeof mine[0]!.healthScore).toBe('number');
    expect(mine[0]!.lastAnalysis).not.toBeNull();
  });

  it('serves a project after a restart from what was stored, with its decisions', async () => {
    const before = await opportunities();
    const decided = before.find((o) => o.status === 'validated');
    const { projects } = await import('../project-states.js');
    await projects.closeAll(); // what a restart loses: everything in memory
    // The first request reopens the project from the store
    const after = await opportunities();
    expect(after.map((o) => o.id).sort()).toEqual(before.map((o) => o.id).sort());
    if (decided) expect(after.find((o) => o.id === decided.id)?.status).toBe('validated');
    expect((await app.inject({ method: 'GET', url: '/api/v1/health-score', headers: auth })).statusCode).toBe(200);
    const metrics = (await app.inject({ method: 'GET', url: '/api/v1/metrics/performance', headers: auth })).json().data as Array<{ label: string; value: string }>;
    expect(metrics.find((m) => m.label === 'Source lines')?.value).not.toBe('0');
  });

  it('exposes the rule catalog and honours disabled rules', async () => {
    const rules = (await app.inject({ method: 'GET', url: '/api/v1/rules', headers: auth })).json().data as Array<{ id: string; precision: number; basis: string; enabled: boolean }>;
    expect(rules.length).toBeGreaterThan(30);
    expect(rules.every((r) => r.enabled && r.precision > 0 && r.basis.length > 0)).toBe(true);

    // One in full, with an example in each language it reads; and none where there is no such rule
    const one = (await app.inject({ method: 'GET', url: '/api/v1/rules/architecture.import-cycle', headers: auth })).json().data as { examples: Array<{ language: string; files: unknown[] }> };
    expect(one).toMatchObject(rules.find((r) => r.id === 'architecture.import-cycle')!);
    expect(one.examples.map((e) => [e.language, e.files.length > 0])).toEqual([['TypeScript', true], ['Python', true]]);
    const none = await app.inject({ method: 'GET', url: '/api/v1/rules/not.a-rule', headers: auth });
    expect([none.statusCode, none.json().message]).toEqual([404, 'No rule has the id "not.a-rule"; GET /api/v1/rules lists them.']);

    const off = await app.inject({ method: 'PUT', url: '/api/v1/rules/architecture.import-cycle', headers: auth, payload: { enabled: false } });
    expect(off.statusCode, off.body).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/v1/rules/not.a-rule', headers: auth, payload: { enabled: false } })).statusCode).toBe(404);

    await analyze();
    const findings = (await app.inject({ method: 'GET', url: '/api/v1/findings?limit=500', headers: auth })).json();
    const list = (Array.isArray(findings.data) ? findings.data : findings.data.findings) as Array<{ metadata?: { rule_id?: string } }>;
    expect(list.length).toBeGreaterThan(5);
    expect(list.some((f) => f.metadata?.rule_id === 'architecture.import-cycle')).toBe(false);
  });
});
