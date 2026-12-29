/**
 * The gate through the real CLI on real files (no mocks): the engine's
 * sample app is copied to a temp dir and analyzed; `analyze` says the
 * verdict and exits by it only when asked, `gate` judges the
 * latest analysis with the decisions recorded since, a project's own rules
 * are read from its configuration, and the one report says the same.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { GateVerdict, Opportunity } from '#core';
import { evaluateGate, fullCoverage } from '#engine';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;

const stored = async (): Promise<Opportunity[]> => JSON.parse(await readFile(join(dir, PRODUCT.folder, 'opportunities.json'), 'utf-8')) as Opportunity[];
const verdictOf = async (...args: string[]): Promise<GateVerdict> => JSON.parse((await run(dir, 'gate', '--json', ...args)).output) as GateVerdict;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'gate-cli-'));
  dir = join(root, 'sample-app');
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
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('the gate, from the command line', () => {
  it('there is nothing to judge before an analysis', async () => {
    const { exitCode, output } = await run(dir, 'gate');
    expect(exitCode).toBe(1);
    expect(output).toContain(`No analysis to judge. Run \`${PRODUCT.command} analyze\` first.`);
  });

  it('analyze says the verdict and the rules in force, and exits 0 unless asked to gate', async () => {
    const { exitCode, output } = await run(dir, 'analyze', dir);
    expect(exitCode).toBe(0);
    const expected = evaluateGate({ opportunities: await stored(), coverage: fullCoverage() });
    expect(expected.verdict).toBe('fail');
    expect(output).toContain(`Gate:           The gate fails: ${expected.failing.length} open opportunities fail the gate (at or above "high").`);
    expect(output).toContain('Fails on an open opportunity at "high" or above, warns at "medium" or above (the default rules).');
  });

  it('analyze --gate exits 2 on a failing gate, naming what fails it and what clears it', async () => {
    const { exitCode, output } = await run(dir, 'analyze', dir, '--gate');
    expect(exitCode).toBe(2);
    const expected = evaluateGate({ opportunities: await stored(), coverage: fullCoverage() });
    for (const hit of expected.failing) expect(output).toContain(`${hit.id.slice(0, 8)}  ${hit.title}`);
    expect(output).toContain('A fix clears it: fix it and analyze again. To dismiss it for everyone, CI included, suppress it in the repository with the reason');
    expect(output).toContain('records the decision in this checkout only: a fresh checkout does not have it.');
  });

  it('--fail-on is the gate with that threshold for one run', async () => {
    const critical = await run(dir, 'analyze', dir, '--fail-on', 'critical');
    expect(critical.exitCode).toBe(2);
    const criticals = (await stored()).filter((o) => o.severity === 'critical');
    expect(critical.output).toContain(`Gate: ${criticals.length} open opportunities fail the gate (at or above "critical").`);
    expect(critical.output).toContain('(this run\'s threshold)');
    expect((await run(dir, 'gate', '--fail-on', 'urgent')).exitCode).toBe(1);
  });

  it('gate gives the same verdict, as text and as JSON, and exits by it', async () => {
    const expected = evaluateGate({ opportunities: await stored(), coverage: fullCoverage() });
    const text = await run(dir, 'gate');
    expect(text.exitCode).toBe(2);
    expect(text.output).toContain(`Judging the ${expected.open} open of the ${(await stored()).length} opportunities`);
    expect(text.output).toContain(`Warnings (${expected.warnings.length}):`);
    const json = await run(dir, 'gate', '--json');
    expect(json.exitCode).toBe(2);
    expect(JSON.parse(json.output)).toEqual(expected);
    expect((await verdictOf('--fail-on', 'critical')).failing.every((h) => h.severity === 'critical')).toBe(true);
  });

  it('a recorded decision clears it; the next analysis keeps the decision, and the gate stays clear', async () => {
    const failing = (await verdictOf()).failing;
    for (const hit of failing) {
      expect((await run(dir, 'opportunities', '--reject', hit.id, '--reason', 'Accepted for the sample.')).exitCode, hit.title).toBe(0);
    }
    const cleared = await run(dir, 'gate');
    expect(cleared.exitCode).toBe(0);
    expect(cleared.output).toMatch(/The gate passes, with \d+ warnings\./);
    // The same code analyzed again: what was decided stays decided
    const again = await run(dir, 'analyze', dir, '--gate');
    expect(again.exitCode, again.output.slice(-400)).toBe(0);
    expect(again.output).toMatch(/Gate: {11}The gate passes, with \d+ warnings\./);
    // The one report says it too
    const report = (await run(dir, 'report', '--format', 'markdown')).output;
    expect(report).toMatch(/## Gate\n\n\*\*The gate passes, with \d+ warnings\.\*\*/);
  });

  it('a project\'s own rules, kept in its configuration, judge it wherever it is run', async () => {
    await mkdir(join(dir, PRODUCT.folder), { recursive: true });
    const config = { version: '1', project: { name: 'sample-app' }, gate: { fail_on: 'none', warn_on: 'none', categories: { accessibility: { fail_on: 'medium' } } } };
    await writeFile(join(dir, PRODUCT.folder, 'config.json'), JSON.stringify(config));
    const verdict = await verdictOf();
    expect(verdict.in_force).toEqual({ rules: { ...config.gate, rules: {} }, source: 'repository', file: `${PRODUCT.folder}/config.json` });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.failing.length).toBeGreaterThan(0);
    expect(verdict.failing.every((h) => h.category === 'accessibility' && h.stated_by === 'category')).toBe(true);
    expect(verdict.warnings).toEqual([]);
    const text = (await run(dir, 'gate')).output;
    expect(text).toContain(`accessibility has its own thresholds (the rules in ${PRODUCT.folder}/config.json).`);
    expect(text).toContain('(at "medium", the threshold of accessibility)');
    // analyze reads the same file
    expect((await run(dir, 'analyze', dir, '--gate')).exitCode).toBe(2);
  });

  it('a misspelled key in the rules is refused, naming it, and nothing is judged by rules that were not meant', async () => {
    await writeFile(join(dir, PRODUCT.folder, 'config.json'), JSON.stringify({ version: '1', project: { name: 'sample-app' }, gate: { failOn: 'critical' } }));
    const { exitCode, output } = await run(dir, 'gate').catch((err: unknown) => ({ exitCode: 1, output: String(err instanceof Error ? err.message : err) }));
    expect(exitCode).not.toBe(0);
    expect(output).toMatch(/Invalid configuration in .*config\.json:\n\s+gate: .*failOn/);
  });
});
