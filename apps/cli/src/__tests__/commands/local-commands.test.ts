/**
 * End-to-end tests of the commands that read `recurrsive analyze` output:
 * the engine fixture is copied to a temp dir, analysed twice (with a file
 * removed in between), and each local command runs on the real files.
 */

import { scoreFindings } from '@recurrsive/engine';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, readdir, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Finding, Opportunity } from '@recurrsive/core';
import { runCli as run } from '../helpers/run-cli.js';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf-8')) as T;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-local-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
  await rm(join(dir, 'app.py'));
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('commands on real analyze output', () => {
  it('health reports measured counts from findings.json and the documented health index', async () => {
    const findings = await readJson<Finding[]>(join(dir, '.recurrsive', 'findings.json'));
    const { output, exitCode } = await run(dir, 'health', '--json');
    expect(exitCode).toBe(0);
    const data = JSON.parse(output);
    expect(data.findings.total).toBe(findings.length);
    expect(data.findings.by_severity.critical).toBe(findings.filter((f) => f.severity === 'critical').length);
    expect(data).not.toHaveProperty('overall_health');

    const text = (await run(dir, 'health')).output;
    expect(text).toContain('Findings by Severity');
    // the index is the one the server shows for the same findings, with its formula stated
    expect(data.health_index.overall).toBe(scoreFindings(findings).overall);
    expect(text).toContain(`Health index: ${scoreFindings(findings).overall}/100`);
    expect(text).toContain('The weights are a choice, not a measurement');
    expect(text).not.toMatch(/Health Score/i);
  });

  it('health fails clearly when there is no analysis output', async () => {
    const empty = join(root, 'empty');
    await mkdir(empty, { recursive: true });
    const { output, exitCode } = await run(empty, 'health');
    expect(exitCode).toBe(1);
    expect(output).toContain('recurrsive analyze');
  });

  it('timeline lists both runs from history.jsonl with the finding delta', async () => {
    const history = (await readFile(join(dir, '.recurrsive', 'history.jsonl'), 'utf-8')).trim().split('\n').map((l) => JSON.parse(l));
    expect(history).toHaveLength(2);
    expect(history[1].findings).toBeLessThan(history[0].findings);

    const { output } = await run(dir, 'timeline', '--json');
    const data = JSON.parse(output);
    expect(data.source).toBe('history.jsonl');
    expect(data.runs.map((r: { findings: number }) => r.findings)).toEqual(history.map((h) => h.findings));
  });

  it('timeline --compare shows the rules whose counts changed', async () => {
    const { output } = await run(dir, 'timeline', '--compare', '1,2', '--json');
    const data = JSON.parse(output);
    const shell = data.changed_rules.find((r: { rule: string }) => r.rule === 'security.shell-command-from-input');
    expect(shell).toEqual({ rule: 'security.shell-command-from-input', before: 1, after: 0 });
  });

  it('report prints the one report, the same text as the file analyze wrote, and nothing else', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const open = opps.filter((o) => !['validated', 'rejected', 'archived'].includes(o.status));
    const written = await readFile(join(dir, '.recurrsive', 'reports', 'analysis-report.md'), 'utf-8');
    const printed = await run(dir, 'report');
    expect(printed.exitCode).toBe(0);
    // Standard output holds the report alone: no banner, no summary, no next steps
    expect(printed.output.trim()).toBe(written.trim());
    expect(written).toMatch(/^# Recurrsive report: sample-app\n/);
    expect(written).toContain(`## Open opportunities (${open.length})`);
    expect(written).toMatch(/\*\*Health index \d+\/100 \((initial|developing|defined|managed|optimizing)\)\.\*\* All \d+ rules ran\./);

    // Every format, to a file
    const page = join(root, 'report.html');
    expect((await run(dir, 'report', '--format', 'html', '--output', page)).exitCode).toBe(0);
    expect(await readFile(page, 'utf-8')).toContain('<h1>Recurrsive report: sample-app</h1>');
    const sarif = JSON.parse((await run(dir, 'report', '--format', 'sarif')).output) as { runs: Array<{ results: Array<{ properties: { opportunityId: string } }> }> };
    expect(new Set(sarif.runs[0]!.results.map((r) => r.properties.opportunityId)).size).toBe(open.length);
    const json = JSON.parse((await run(dir, 'report', '--format', 'json')).output) as { report: string; opportunities: { open: unknown[] } };
    expect(json.report).toBe('recurrsive-analysis');
    expect(json.opportunities.open).toHaveLength(open.length);
  });

  it('policy check evaluates every open opportunity in opportunities.json, with one meaning of "passed"', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const open = opps.filter((o) => !['validated', 'rejected', 'archived'].includes(o.status));
    const { output } = await run(dir, 'policy', 'check', '--json');
    const { summary, results } = JSON.parse(output) as {
      summary: { total: number; passed: number; blocked: number; needs_approval: number; warned: number };
      results: Array<{ id: string; passed: boolean; action: string }>;
    };
    // A fixed or rejected opportunity is nobody's to approve or block
    expect(summary.total).toBe(open.length);
    expect(results.map((r) => r.id).sort()).toEqual(open.map((o) => o.id).sort());
    // Passing = no rule blocks it or wants it approved; a warning does not fail it
    for (const r of results) expect(r.passed, r.id).toBe(r.action === 'allow' || r.action === 'warn');
    expect(summary.passed + summary.blocked + summary.needs_approval).toBe(summary.total);
    expect(summary.blocked).toBe(results.filter((r) => r.action === 'block').length);
    expect(summary.blocked).toBeGreaterThan(0); // the sample has critical security opportunities
  });

  it('opportunities --json gives the stored opportunities with their rank, and honours the filters', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const all = await run(dir, 'opportunities', '--json');
    expect(all.exitCode).toBe(0);
    const data = JSON.parse(all.output) as { total: number; opportunities: Array<Opportunity & { ranking: { rank: number } | null }> };
    expect(data.total).toBe(opps.length);
    expect(data.opportunities.map((o) => o.id).sort()).toEqual(opps.map((o) => o.id).sort());
    // Open opportunities are ranked from 1; a closed one has no rank
    const ranks = data.opportunities.map((o) => o.ranking?.rank).filter((r): r is number => typeof r === 'number').sort((a, b) => a - b);
    expect(ranks[0]).toBe(1);
    expect(new Set(ranks).size).toBe(ranks.length);

    const security = JSON.parse((await run(dir, 'opportunities', '--json', '--filter', 'security', '--top', '2')).output) as typeof data;
    expect(security.opportunities.length).toBeLessThanOrEqual(2);
    expect(security.opportunities.every((o) => o.category === 'security')).toBe(true);
    expect(security.total).toBe(opps.length);
  });

  it('a command that could not do what was asked exits with 1', async () => {
    for (const args of [
      ['opportunities', '--detail', 'no-such-opportunity'],
      ['report', '--format', 'xml'],
      ['snapshot', 'import', join(root, 'no-such-snapshot.json')],
    ]) {
      const { exitCode, output } = await run(dir, ...args);
      expect(exitCode, `${args.join(' ')}: ${output.slice(-200)}`).toBe(1);
    }
    const notJson = join(root, 'not-json.json');
    await writeFile(notJson, 'not json');
    expect((await run(dir, 'snapshot', 'import', notJson)).exitCode).toBe(1);
    const wrongShape = join(root, 'wrong-shape.json');
    await writeFile(wrongShape, JSON.stringify({ entities: [] }));
    expect((await run(dir, 'snapshot', 'import', wrongShape)).exitCode).toBe(1);

    const empty = join(root, 'empty-for-opportunities');
    await mkdir(empty, { recursive: true });
    const none = await run(empty, 'opportunities', '--json');
    expect(none.exitCode).toBe(1);
    expect(none.output).toContain('recurrsive analyze');
  });

  it('every failure a command reports comes with a failing exit code', async () => {
    // Read from the source: an `error(...)` that is not followed by an exit code, an exit or a throw
    const commands = join(__dirname, '..', '..', 'commands');
    const silent: string[] = [];
    for (const file of (await readdir(commands)).filter((f) => f.endsWith('.ts'))) {
      const lines = (await readFile(join(commands, file), 'utf-8')).split('\n');
      lines.forEach((line, i) => {
        if (!/(?<![.\w])error\(/.test(line) || /^\s*(\/\/|\*)/.test(line) || /function error/.test(line)) return;
        if (!/process\.exit\(|process\.exitCode\s*=|throw /.test(lines.slice(i, i + 16).join('\n'))) silent.push(`${file}:${i + 1}: ${line.trim().slice(0, 80)}`);
      });
    }
    expect(silent).toEqual([]);
  });

  it('opportunity detail shows the impact, effort and confidence basis', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const opp = opps.find((o) => o.expected_impact.quantification?.status === 'not_quantified')!;
    const { output } = await run(dir, 'opportunities', '--detail', opp.id.slice(0, 8));
    expect(output).toContain('Quantified: no');
    expect(output).toContain('Missing data:');
    expect(output).toContain(`basis: ${opp.reasoning.reasoning_trace}`);
    expect(output).toContain(`~${opp.effort.estimated_hours}h`);
    expect(output).toMatch(/Effort = .*rule estimate, not measured/);
  });

  it('opportunity detail shows the problem as its statements, each on a line of its own', async () => {
    // The whole sample app (this file's own copy has lost app.py): rules that find something in two files say a statement for each
    const whole = join(root, 'whole');
    await cp(FIXTURE, whole, { recursive: true });
    expect((await run(whole, 'analyze', whole)).exitCode).toBe(0);
    const opps = await readJson<Opportunity[]>(join(whole, '.recurrsive', 'opportunities.json'));
    const several = opps.find((o) => o.problem.includes('\n'))!;
    const statements = several.problem.split('\n');
    expect(statements.length).toBeGreaterThan(1);
    const { output } = await run(whole, 'opportunities', '--detail', several.id.slice(0, 8));
    for (const statement of statements) expect(output).toContain(`\n  ${statement}\n`);
  }, 60_000);

  it('accepts an opportunity by the 8-character ID shown in the list', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const target = opps.filter((o) => o.status === 'proposed').at(-1)!;
    const { exitCode } = await run(dir, 'opportunities', '--accept', target.id.slice(0, 8), '--reason', 'test');
    expect(exitCode).toBe(0);
    const after = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    expect(after.find((o) => o.id === target.id)!.status).toBe('accepted');
  });

  it('rejects as a false positive, which only a rejection can say', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    const target = opps.find((o) => o.status === 'proposed')!;
    expect((await run(dir, 'opportunities', '--accept', target.id.slice(0, 8), '--false-positive')).exitCode).toBe(1);
    const { exitCode } = await run(dir, 'opportunities', '--reject', target.id.slice(0, 8), '--false-positive', '--reason', 'fixture');
    expect(exitCode).toBe(0);
    const after = await readJson<Opportunity[]>(join(dir, '.recurrsive', 'opportunities.json'));
    expect(after.find((o) => o.id === target.id)).toMatchObject({ status: 'rejected', false_positive: true, decision_reason: 'fixture' });
  });

  it('search finds entities in the knowledge graph written by analyze', async () => {
    const { output, exitCode } = await run(dir, 'search', 'summarize', '--json');
    expect(exitCode).toBe(0);
    expect(JSON.parse(output).map((e: { name: string }) => e.name)).toContain('summarize');
  });

  it('graph --neighbors accepts an ID prefix', async () => {
    const [entity] = JSON.parse((await run(dir, 'search', 'summarize', '--json')).output) as Array<{ id: string }>;
    const { output, exitCode } = await run(dir, 'graph', '--neighbors', entity!.id.slice(0, 8));
    expect(exitCode).toBe(0);
    expect(output).toContain('Neighbors of: summarize');
  });

  it('snapshot export/import round-trips entities with structured properties', async () => {
    const snap = join(root, 'snap.json');
    expect((await run(dir, 'snapshot', 'export', '--output', snap)).exitCode).toBe(0);
    const exported = await readJson<{ entities: Array<{ properties: unknown; tags: unknown }>; relationships: unknown[] }>(snap);
    expect(exported.entities.length).toBeGreaterThan(0);
    for (const e of exported.entities) {
      expect(typeof e.properties).toBe('object');
      expect(Array.isArray(e.tags)).toBe(true);
    }

    const target = join(root, 'imported');
    await mkdir(target, { recursive: true });
    expect((await run(target, 'snapshot', 'import', snap)).exitCode).toBe(0);
    expect(existsSync(join(target, '.recurrsive', 'graph.db'))).toBe(true);
    const reexport = join(root, 'snap2.json');
    expect((await run(target, 'snapshot', 'export', '--output', reexport)).exitCode).toBe(0);
    const again = await readJson<typeof exported>(reexport);
    expect(again.entities.length).toBe(exported.entities.length);
    expect(again.relationships.length).toBe(exported.relationships.length);
  });
});
