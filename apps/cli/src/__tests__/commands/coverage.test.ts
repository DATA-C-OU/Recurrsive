/**
 * What an analysis checked, through the real CLI on the engine fixture: an
 * analysis limited to one analyzer scores only the dimensions it measured
 * and says so, `--fail-on` passes it only on what it found, and a summary
 * written before coverage was recorded says that rather than claiming every
 * rule ran.
 */

import { ANALYZER_DEFINITIONS, standingRules } from '#analyzers';
import { COVERAGE_NOT_RECORDED } from '#engine';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
// the rules of an analysis that asks for nothing beyond the repository
const ALL_RULES = standingRules().length;
const SECURITY_RULES = ANALYZER_DEFINITIONS.find((a) => a.id === 'security')!.rules.length;
let root: string;
let dir: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'coverage-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('what an analysis checked', () => {
  it('an analysis of one analyzer says which rules ran and scores only what they measured', async () => {
    const analysis = await run(dir, 'analyze', dir, '--analyzers', 'security');
    expect(analysis.exitCode, analysis.output.slice(-300)).toBe(0);
    expect(analysis.output).toMatch(new RegExp(`Rules: +${SECURITY_RULES} of ${ALL_RULES} rules ran; left out: `));

    const { output, exitCode } = await run(dir, 'health', '--json');
    expect(exitCode).toBe(0);
    const data = JSON.parse(output);
    expect(data.coverage).toMatchObject({ recorded: true, complete: false, conclusive: true, rules: { run: SECURITY_RULES, total: ALL_RULES } });
    expect(data.health_index.complete).toBe(false);
    const dimensions = data.health_index.dimensions as Array<{ dimension: string; score: number | null; rules: { run: number } }>;
    expect(dimensions.find((d) => d.dimension === 'security')!.score).toEqual(expect.any(Number));
    const unmeasured = dimensions.filter((d) => d.rules.run === 0);
    expect(unmeasured.length).toBeGreaterThan(0);
    expect(unmeasured.every((d) => d.score === null)).toBe(true);

    const text = (await run(dir, 'health')).output;
    expect(text).toContain('(from the rules that ran)');
    expect(text).toContain('not measured');
  });

  it('--fail-on judges what ran: open opportunities at or above the severity fail it, rules left out on purpose do not', async () => {
    // The fixture has a critical security finding: the gate fails on it, with the reason
    const failing = await run(dir, 'analyze', dir, '--analyzers', 'security', '--fail-on', 'critical');
    expect(failing.exitCode).toBe(2);
    expect(failing.output).toMatch(/Gate: \d+ open opportunit(y fails|ies fail) the gate \(at or above "critical"\)\./);
    // The gate reads what is open, whichever run found it: an analysis of other rules does not clear what an earlier one found
    const carried = await run(dir, 'analyze', dir, '--analyzers', 'docs', '--fail-on', 'critical');
    expect(carried.exitCode).toBe(2);
    expect(carried.output).not.toContain('cannot be said to pass');
    // Where nothing at that severity is open, an analyzer with nothing at it passes, though most rules were left out
    const fresh = join(root, 'fresh');
    await cp(FIXTURE, fresh, { recursive: true });
    const passing = await run(fresh, 'analyze', fresh, '--analyzers', 'docs', '--fail-on', 'critical');
    expect(passing.exitCode, passing.output.slice(-300)).toBe(0);
    expect(passing.output).not.toContain('cannot be said to pass');
  });

  it('a summary written before coverage was recorded says so, and is scored as it was then', async () => {
    const summaryPath = join(dir, PRODUCT.folder, 'analysis.json');
    const summary = JSON.parse(await readFile(summaryPath, 'utf-8')) as Record<string, unknown>;
    delete summary['coverage'];
    await writeFile(summaryPath, JSON.stringify(summary));

    const data = JSON.parse((await run(dir, 'health', '--json')).output);
    expect(data.coverage).toMatchObject({ recorded: false, complete: null, summary: COVERAGE_NOT_RECORDED });
    expect(data.health_index.dimensions.every((d: { score: number | null }) => typeof d.score === 'number')).toBe(true);
    expect((await run(dir, 'health')).output).toContain(COVERAGE_NOT_RECORDED);
  });
});
