/**
 * The gate through the real server and engine (no mocks): a copy of the
 * engine's sample app is analyzed through the API; `GET /api/v1/gate` judges
 * the project's opportunities as they are now, by the rules in force at its
 * latest analysis. Covers: nothing to judge before an analysis, the default
 * rules, a decision clearing it without a new analysis, the project's own
 * rules read from the analyzed repository, rules that cannot be read failing
 * it, the report saying the same, and the rules surviving a restart.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { GateVerdict, Opportunity } from '#core';
import { PRODUCT, DEFAULT_GATE_RULES } from '#core';
import { evaluateGate, fullCoverage } from '#engine';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');

let app: FastifyInstance;
let dir = '';
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'gate-admin')).token}` };
const viewer = { authorization: `Bearer ${(await signIn('viewer', 'gate-viewer')).token}` };

type Gate = GateVerdict & { summary: string; rules_summary: string; analyzed_at: string };

const get = async (url: string, headers = admin) => app.inject({ method: 'GET', url, headers });
const gate = async (): Promise<Gate> => (await get(`/api/v1/gate?project=${projectId}`)).json().data as Gate;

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

async function opportunities(): Promise<Opportunity[]> {
  const res = await get(`/api/v1/opportunities?limit=200&project=${projectId}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data as Opportunity[];
}

async function configure(gateRules: unknown | string): Promise<void> {
  await mkdir(join(dir, PRODUCT.folder), { recursive: true });
  const content = typeof gateRules === 'string' ? gateRules : JSON.stringify({ version: '1', project: { name: 'sample-app' }, gate: gateRules });
  await writeFile(join(dir, PRODUCT.folder, 'config.json'), content);
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'gate-server-'));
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
}, 60_000);

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
  delete process.env[PRODUCT.setting('ALLOWED_PATHS')];
});

describe('GET /api/v1/gate', () => {
  it('has nothing to judge before an analysis, and is not for the signed-out', async () => {
    const none = await get('/api/v1/gate');
    expect(none.statusCode).toBe(404);
    expect(none.json()).toMatchObject({ code: 'NO_ANALYSIS' });
    expect((await app.inject({ method: 'GET', url: '/api/v1/gate' })).statusCode).toBe(401);
  });

  it('judges the open opportunities by the default rules: the engine\'s verdict, in the sentences every surface says', async () => {
    await analyze();
    const all = await opportunities();
    const expected = evaluateGate({ opportunities: all, coverage: fullCoverage() });
    const verdict = await gate();
    expect(verdict).toMatchObject(expected);
    expect(verdict.verdict).toBe('fail');
    expect(verdict.in_force).toEqual({ rules: DEFAULT_GATE_RULES, source: 'default' });
    expect(verdict.summary).toBe(`The gate fails: ${verdict.failing.length} open opportunities fail the gate (at or above "critical").`);
    expect(verdict.rules_summary).toBe('Fails on what the code added to an open opportunity at "high" or above, and on any open opportunity at "critical" or above; warns at "medium" or above (the default rules).');
    expect(verdict.failing.map((h) => h.id)).toEqual(all.filter((o) => o.severity === 'critical').map((o) => o.id));
    // A first analysis: what is high was there, and is held where it is
    expect(verdict.held.map((h) => h.id)).toEqual(all.filter((o) => o.severity === 'high').map((o) => o.id));
    expect(verdict.held.length).toBeGreaterThan(1);
    // Anyone who may read the project may read its verdict
    expect((await get(`/api/v1/gate?project=${projectId}`, viewer)).json().data.verdict).toBe('fail');
  });

  it('the report of the analysis says the same', async () => {
    const verdict = await gate();
    const markdown = await get(`/api/v1/reports/markdown?project=${projectId}`);
    expect(markdown.statusCode, markdown.body.slice(0, 200)).toBe(200);
    expect(markdown.body).toContain(`## Gate\n\n**${verdict.summary}** ${verdict.rules_summary}`);
  });

  it('a recorded decision clears it at once: no new analysis is needed', async () => {
    const before = await gate();
    for (const hit of before.failing) {
      const res = await app.inject({
        method: 'PATCH', url: `/api/v1/opportunities/${hit.id}?project=${projectId}`, headers: admin,
        payload: { status: 'rejected', reason: 'Accepted for the sample.' },
      });
      expect(res.statusCode, res.body).toBe(200);
    }
    const after = await gate();
    expect(after).toMatchObject({ verdict: 'pass', failing: [], reasons: [] });
    expect(after.open).toBe(before.open - before.failing.length);
    expect(after.warnings).toEqual(before.warnings);
    expect(after.held).toEqual(before.held);
    expect(after.summary).toBe(`The gate passes: ${after.held.length} open opportunities (at or above "high") were there when first found, and the code has added to none. ${after.warnings.length} warnings.`);
    // The next analysis of the same code keeps the decisions, and the gate stays clear
    await analyze();
    expect((await gate()).verdict).toBe('pass');
  });

  it('holds the project to adding no more of what was there: what the code adds fails it, and taking that out clears it', async () => {
    const held = (await gate()).held;
    // A second copy of a file holds again what the first one held
    await cp(join(dir, 'src/server.ts'), join(dir, 'src/server-copy.ts'));
    await analyze();
    const verdict = await gate();
    expect(verdict.verdict).toBe('fail');
    const added = verdict.failing.filter((h) => h.because === 'added');
    expect(added.length).toBeGreaterThan(0);
    expect(verdict.failing).toEqual(added);
    for (const hit of added) {
      expect(hit.threshold).toBe('high');
      expect(hit.places!.now, hit.title).toBeGreaterThan(hit.places!.were);
    }
    // What it added to is no longer merely held; the rest still is
    expect(verdict.held.length).toBeLessThan(held.length + added.length);
    expect(verdict.summary).toMatch(/^The gate fails: The code added to \d+ open opportunit(y|ies) since (it was|they were) first found \(at or above "high"\)\.$/);
    const said = (await get(`/api/v1/inbox?project=${projectId}`)).json().data.sections[0] as { key: string; items: Array<{ id: string; why: string }> };
    expect(said.key).toBe('fails_gate');
    expect(said.items.find((i) => i.id === added[0]!.id)!.why).toMatch(/^The code added to it, in src\/server-copy\.ts: \d+ places? at "high" or above(, and none| where \d+ (was|were) there) when it was first found\. The gate fails on what is added at "high" or above\. /);
    // Where it is: the file that was written. Its case comes first, and is told from what was there
    for (const hit of added) expect(hit.places!.in).toEqual(['src/server-copy.ts']);
    const shown = (await get(`/api/v1/opportunities/${added[0]!.id}?project=${projectId}`)).json().data as { cases: Array<{ added?: true; locations: Array<{ file: string }> }> };
    expect(shown.cases[0]).toMatchObject({ added: true });
    expect(shown.cases[0]!.locations.some((l) => l.file === 'src/server-copy.ts')).toBe(true);
    expect(shown.cases.filter((c) => c.added).length).toBeLessThan(shown.cases.length);
    // Taken out again, the project holds what it held, and passes
    await rm(join(dir, 'src/server-copy.ts'));
    await analyze();
    const after = await gate();
    expect(after.verdict).toBe('pass');
    expect(after.held.map((h) => h.id)).toEqual(held.map((h) => h.id));
  });

  it('reads the project\'s own rules from the analyzed repository', async () => {
    const rules = { fail_on: 'none', warn_on: 'none', categories: { accessibility: { fail_on: 'medium' } }, rules: {} };
    await configure(rules);
    // The rules are those of the latest analysis: the file alone changes nothing until the project is analyzed again
    expect((await gate()).in_force.source).toBe('default');
    await analyze();
    const verdict = await gate();
    // Its `fail_on` alone is its one threshold, for what the code adds too
    expect(verdict.in_force).toEqual({ rules: { ...rules, fail_on_added: rules.fail_on }, source: 'repository', file: `${PRODUCT.folder}/config.json` });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.failing.length).toBeGreaterThan(0);
    expect(verdict.failing.every((h) => h.category === 'accessibility' && h.threshold === 'medium' && h.stated_by === 'category')).toBe(true);
    expect(verdict.warnings).toEqual([]);
    expect(verdict.rules_summary).toBe(`Fails on an open opportunity at nothing; warns at nothing; accessibility has its own thresholds (the rules in ${PRODUCT.folder}/config.json).`);
  });

  it('keeps the rules across a restart', async () => {
    const before = await gate();
    await projects.closeAll(); // what a restart loses: everything in memory
    expect(await gate()).toEqual(before);
  });

  it('rules that cannot be read fail the gate, saying what is wrong with them', async () => {
    await configure({ failOn: 'critical' });
    await analyze();
    const misspelled = await gate();
    expect(misspelled.verdict).toBe('fail');
    expect(misspelled.in_force.problem).toMatch(new RegExp(`^\\.${PRODUCT.id}/config\\.json is not valid: gate: .*failOn`));
    expect(misspelled.reasons).toContain(`The project's gate rules could not be read (${misspelled.in_force.problem}), so it cannot be said to pass.`);

    await configure('{ "gate": ');
    await analyze();
    expect((await gate()).in_force.problem).toMatch(new RegExp(`^\\.${PRODUCT.id}/config\\.json could not be read: `));

    // A rule the analysis does not have gates nothing, and is said
    await configure({ fail_on: 'none', warn_on: 'none', rules: { 'security.no-such-rule': { fail_on: 'low' } } });
    await analyze();
    const unknown = await gate();
    expect(unknown).toMatchObject({ verdict: 'pass', failing: [] });
    expect(unknown.notes).toEqual(['The gate\'s rules name "security.no-such-rule", which is no rule of this analysis: it gates nothing.']);
  });
});
