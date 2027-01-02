/**
 * End-to-end tests of the commands that read `analyze` output:
 * the engine fixture is copied to a temp dir, analyzed twice (with a file
 * removed in between), and each local command runs on the real files.
 */

import { FINDINGS_FILTERS, findingsWhere, scoreFindings } from '#engine';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, readdir, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PRODUCT, hoursSaid } from '#core';
import type { Finding, Opportunity } from '#core';
import { createProgram } from '../../index.js';
import { runCli as run } from '../helpers/run-cli.js';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
/** What the latest `analyze` printed: what a person reads first. */
let analysisSaid = '';
let dir: string;

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf-8')) as T;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'local-'));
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
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
  await rm(join(dir, 'app.py'));
  execFileSync('git', ['add', '--all'], { cwd: dir });
  const secondCommitEnv = { ...gitEnv, GIT_AUTHOR_DATE: '2026-12-09T00:00:00.000Z', GIT_COMMITTER_DATE: '2026-12-09T00:00:00.000Z' };
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: remove sample Python file'], { cwd: dir, env: secondCommitEnv });
  const second = await run(dir, 'analyze', dir);
  expect(second.exitCode).toBe(0);
  analysisSaid = second.output;
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('commands on real analyze output', () => {
  it('health reports measured counts from findings.json and the documented health index', async () => {
    const findings = await readJson<Finding[]>(join(dir, PRODUCT.folder, 'findings.json'));
    const { output, exitCode } = await run(dir, 'health', '--json');
    expect(exitCode).toBe(0);
    const data = JSON.parse(output);
    expect(data.findings.total).toBe(findings.length);
    expect(data.findings.by_severity.critical).toBe(findings.filter((f) => f.severity === 'critical').length);
    expect(data).not.toHaveProperty('overall_health');

    const text = (await run(dir, 'health')).output;
    expect(text).toContain('Findings by Severity');
    // the index is the one the server shows for the same findings, with its formula stated
    expect(data.coverage.product_lines).toBeGreaterThan(0);
    expect(data.health_index.overall).toBe(scoreFindings(findings, data.coverage.product_lines).overall);
    expect(text).toContain(`Health index: ${scoreFindings(findings, data.coverage.product_lines).overall}/100`);
    expect(text).toContain('The weights are a choice, not a measurement');
    expect(text).not.toMatch(/Health Score/i);
  });

  it('findings lists what the rules found by the one filter every surface has: by rule, and where', async () => {
    const findings = await readJson<Finding[]>(join(dir, PRODUCT.folder, 'findings.json'));
    const listed = async (...args: string[]): Promise<{ total: number; findings: Finding[] }> => {
      const { output, exitCode } = await run(dir, 'findings', '--json', '--limit', '1000', ...args);
      expect(exitCode, args.join(' ')).toBe(0);
      return JSON.parse(output) as { total: number; findings: Finding[] };
    };
    expect((await listed()).findings.map((f) => f.id)).toEqual(findingsWhere(findings, {}).map((f) => f.id));

    // Each name the filter has is an option of the command, and narrows as the engine's filter does
    const one = findings.find((f) => f.locations.length > 0)!;
    const asked: Record<(typeof FINDINGS_FILTERS)[number], string> = {
      severity: one.severity, category: one.category, dimension: 'security', analyzer: one.analyzer_id, rule: String(one.metadata?.['rule_id']), path: one.locations[0]!.file,
    };
    const help = (await run(dir, 'findings', '--help')).output;
    for (const name of FINDINGS_FILTERS) {
      expect(help, name).toContain(`--${name} <`);
      expect((await listed(`--${name}`, asked[name])).findings.map((f) => f.id), name).toEqual(findingsWhere(findings, { [name]: asked[name] }).map((f) => f.id));
    }

    // As a person reads it: a rule's name once, each finding's place under it, and the opportunity it belongs to
    const text = (await run(dir, 'findings', '--rule', asked.rule)).output;
    expect(text.split(one.title).length - 1).toBe(findingsWhere(findings, { rule: asked.rule }).some((f) => f.severity !== one.severity) ? 2 : 1);
    expect(text).toContain(asked.rule);
    expect(text).toMatch(new RegExp(`its opportunity: ${PRODUCT.id} opportunities [0-9a-f]{8}`));
    expect((await run(dir, 'findings', '--path', 'no/such/place')).output).toContain('matches.');

    // A value outside a filter's vocabulary is refused in words, with a failing exit code
    const refusal = await run(dir, 'findings', '--severity', 'grave');
    expect(refusal.exitCode).toBe(1);
    expect(refusal.output).toContain('--severity must be one of critical, high, medium, low, info');
  });

  it('a first run says what each number is of: the rule it was not asked to run, the kinds under their own words, the fix\'s risk as the fix\'s', async () => {
    const NOT_ASKED = '1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.';
    // The analysis: its count of rules never passes over the one the product has besides, and says how to ask for it
    expect(analysisSaid).toContain(`Not asked:      ${NOT_ASKED}`);
    expect(analysisSaid).toContain(`\`${PRODUCT.command} analyze --vulnerabilities\` asks an advisory database (osv.dev)`);

    // Health: the rules that ran, the one that was not asked for, and both numbers explained
    const health = (await run(dir, 'health')).output;
    const rulesRun = [...health.matchAll(/│ (\d+) of (\d+)\s*$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
    const total = rulesRun.reduce((sum, [, of]) => sum + of!, 0);
    expect(total).toBeGreaterThan(40);
    expect(health).toContain(`Rules:      All ${total} rules ran. ${NOT_ASKED}`);
    expect(health).toContain('Health index: 100 × e^(−weight / (200 × size))');
    expect(health).toContain("A dimension's score is 100 × e^(−findings / (10 × size))");
    expect(health).toMatch(/Open items: \d+ of \d+ {2}│ {2}risks: \d+ {2}│ {2}debt: \d+ {2}│ {2}improvements: \d+/);

    // The list: three kinds under three words, none of them the list's own name
    const listed = (await run(dir, 'opportunities')).output;
    expect(listed).toMatch(/Total: \d+ {2}│ {2}risks: \d+ {2}│ {2}debt: \d+ {2}│ {2}improvements: \d+/);
    expect(listed).not.toMatch(/opportunities: \d/);
    expect(listed).toMatch(/│ Kind\s+│/);
    expect(listed).toMatch(/│ improvement\s+│/);
    expect(listed).not.toMatch(/│ opportunity\s+│/);
    const kinds = [...listed.matchAll(/(risks|debt|improvements): (\d+)/g)].reduce((sum, m) => sum + Number(m[2]), 0);
    expect(kinds).toBe(Number(/Total: (\d+)/.exec(listed)![1]));

    // One opportunity: the problem's severity and the fix's risk are told apart
    const id = /│ (\w{8})\s*$/m.exec(listed)![1]!;
    const detail = (await run(dir, 'opportunities', '--detail', id)).output;
    expect(detail).toMatch(/^ {2}(critical|high|medium|low) · [a-z_]+ · (risk|debt|improvement) · /im);
    expect(detail).toMatch(/^ {2}Fix risk {5}(low|medium|high)\. /m);
    expect(detail).not.toMatch(/^\s*(Type|Risk):/m);
    expect(detail).not.toContain('Risk Assessment');
  });

  it('health fails clearly when there is no analysis output', async () => {
    const empty = join(root, 'empty');
    await mkdir(empty, { recursive: true });
    const { output, exitCode } = await run(empty, 'health');
    expect(exitCode).toBe(1);
    expect(output).toContain(`${PRODUCT.command} analyze`);
  });

  it('timeline lists both runs from history.jsonl with the finding delta', async () => {
    const history = (await readFile(join(dir, PRODUCT.folder, 'history.jsonl'), 'utf-8')).trim().split('\n').map((l) => JSON.parse(l));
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
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const open = opps.filter((o) => !['validated', 'rejected', 'archived'].includes(o.status));
    const written = await readFile(join(dir, PRODUCT.folder, 'reports', 'analysis-report.md'), 'utf-8');
    const printed = await run(dir, 'report');
    expect(printed.exitCode).toBe(0);
    // Standard output holds the report alone: no banner, no summary, no next steps
    expect(printed.output.trim()).toBe(written.trim());
    expect(written).toMatch(new RegExp(`^# ${PRODUCT.name} report: sample-app\\n`));
    expect(written).toContain(`## Open opportunities (${open.length})`);
    expect(written).toMatch(/\*\*Health index \d+\/100\.\*\* All \d+ rules ran\./);

    // Every format, to a file
    const page = join(root, 'report.html');
    expect((await run(dir, 'report', '--format', 'html', '--output', page)).exitCode).toBe(0);
    expect(await readFile(page, 'utf-8')).toContain(`<h1>${PRODUCT.name} report: sample-app</h1>`);
    const sarif = JSON.parse((await run(dir, 'report', '--format', 'sarif')).output) as { runs: Array<{ results: Array<{ properties: { opportunityId: string } }> }> };
    expect(new Set(sarif.runs[0]!.results.map((r) => r.properties.opportunityId)).size).toBe(open.length);
    const json = JSON.parse((await run(dir, 'report', '--format', 'json')).output) as { report: string; opportunities: { open: unknown[] } };
    expect(json.report).toBe('analysis');
    expect(json.opportunities.open).toHaveLength(open.length);
  });

  it('opportunities --json gives the stored opportunities with their rank, and honours the filters', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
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
      ['opportunities', 'no-such-opportunity'],
      ['report', '--format', 'xml'],
      ['graph', '--export', join(root, 'graph.csv'), '--format', 'csv'],
      ['graph', '--format', 'graphml'],
    ]) {
      const { exitCode, output } = await run(dir, ...args);
      expect(exitCode, `${args.join(' ')}: ${output.slice(-200)}`).toBe(1);
    }
    // ...and wrote nothing
    expect(existsSync(join(root, 'graph.csv'))).toBe(false);

    const empty = join(root, 'empty-for-opportunities');
    await mkdir(empty, { recursive: true });
    const none = await run(empty, 'opportunities', '--json');
    expect(none.exitCode).toBe(1);
    expect(none.output).toContain(`${PRODUCT.command} analyze`);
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

  it('an opportunity is shown by its id alone, and an id beside a decision decides on nothing', async () => {
    const [first, second] = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const byId = await run(dir, 'opportunities', first!.id.slice(0, 8));
    expect(byId.exitCode, byId.output).toBe(0);
    expect(byId.output).toBe((await run(dir, 'opportunities', '--detail', first!.id.slice(0, 8))).output);
    expect(byId.output).toContain(first!.title);
    // The list points at it
    expect((await run(dir, 'opportunities')).output).toContain(`${PRODUCT.command} opportunities <id>`);
    // An id after the reason was meant as one more to accept: nothing is decided, and the command to write is said
    const [a, b] = [first!.id.slice(0, 8), second!.id.slice(0, 8)];
    const mixed = await run(dir, 'opportunities', '--accept', a, '--reason', 'this sprint', b);
    expect(mixed.exitCode).toBe(1);
    expect(mixed.output).toContain(`To accept several, name them after the option: ${PRODUCT.command} opportunities --accept ${a} ${b}`);
    expect((await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'))).find((o) => o.id === first!.id)!.status).toBe(first!.status);
  });

  it('opportunity detail shows the impact, effort and confidence basis', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const opp = opps.find((o) => o.expected_impact.quantification?.status === 'not_quantified')!;
    const { output } = await run(dir, 'opportunities', '--detail', opp.id.slice(0, 8));
    // what would quantify it, or that nothing would
    expect(output).toMatch(/Impact {7}not quantified(; it needs |: no runtime data measures this effect)/);
    expect(output).toContain(`Confidence   ${opp.reasoning.reasoning_trace}`);
    // the estimate as every surface writes it, and how it was made
    expect(output).toContain(`~${hoursSaid(opp.effort.estimated_hours!)} of effort`);
    expect(output).toMatch(/Effort = .*rule estimate, not measured/);
  });

  it('opportunity detail reads as its page does: what is wrong, how to fix it, the decision, what it rests on', async () => {
    const [opp] = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const { output } = await run(dir, 'opportunities', '--detail', opp!.id.slice(0, 8));
    const at = [opp!.expected_impact.summary, 'What Is Wrong, and Where', 'How to Fix It', `--accept ${opp!.id.slice(0, 8)}`, 'What It Rests On', 'How a Fix Is Verified'].map((part) => output.indexOf(part));
    expect(at.every((i) => i >= 0), output).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('--prompt prints what hands an opportunity to a coding agent and nothing else, and refuses for a closed one', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const opp = opps.find((o) => o.locations.length > 1)!;
    const { output, exitCode } = await run(dir, 'opportunities', '--prompt', opp.id.slice(0, 8));
    expect(exitCode).toBe(0);
    expect(output).toMatch(/^Fix this in the repository you are in, and check the fix before you stop\.\n/);
    expect(output).toContain(`# ${opp.title}\n`);
    expect(output).toContain(opp.recommendation);
    expect(output).toContain(`- ${opp.locations[0]!.file}`);
    expect(output.trimEnd()).toMatch(/The next analysis verifies the fix\.$/);

    const other = opps.find((o) => o.id !== opp.id)!.id.slice(0, 8);
    await run(dir, 'opportunities', '--reject', other, '--reason', 'here for the test');
    const closed = await run(dir, 'opportunities', '--prompt', other);
    expect(closed.exitCode).toBe(1);
    expect(closed.output).toContain(`It is rejected: there is nothing to fix. Reopen it first: ${PRODUCT.command} opportunities --reopen ${other}`);
    await run(dir, 'opportunities', '--reopen', other);
  });

  it('opportunity detail shows what is wrong case by case, with the code of each place and the lines it points at marked', async () => {
    // The whole sample app (this file's own copy has lost app.py): rules that find something in two files say a statement for each
    const whole = join(root, 'whole');
    await cp(FIXTURE, whole, { recursive: true });
    expect((await run(whole, 'analyze', whole)).exitCode).toBe(0);
    const opps = await readJson<Opportunity[]>(join(whole, PRODUCT.folder, 'opportunities.json'));
    const several = opps.find((o) => o.problem.includes('\n'))!;
    const statements = several.problem.split('\n');
    expect(statements.length).toBeGreaterThan(1);
    const { output } = await run(whole, 'opportunities', '--detail', several.id.slice(0, 8));
    statements.forEach((statement, i) => expect(output).toContain(`  ${i + 1}. ${statement}\n`));
    const { file, start_line: line } = several.locations[0]!;
    const written = (await readFile(join(whole, file), 'utf-8')).split('\n')[line! - 1]!;
    expect(output).toContain(`     ${file}:${line}`);
    expect(output).toContain(`     ▌ ${String(line).padStart(4)}  ${written}\n`);

    // How a place is reached, a step a line, before the place
    const reached = opps.find((o) => o.locations.some((l) => l.way))!;
    const [place] = reached.locations;
    const [entry, call] = place!.way!;
    const steps = (await run(whole, 'opportunities', '--detail', reached.id.slice(0, 8))).output;
    const from = (await readFile(join(whole, entry!.file), 'utf-8')).split('\n')[entry!.start_line - 1]!.trim();
    expect(steps).toContain(`     How it is reached:\n     1. ${entry!.says}  ${entry!.file}:${entry!.start_line}\n        ${from}\n     2. ${call!.says}  `);
    expect(steps.indexOf(`     2. ${call!.says}`)).toBeLessThan(steps.indexOf(`     ${place!.file}:${place!.start_line}\n`));

    // A project that keeps no code says so, and its places are still named
    await writeFile(join(whole, PRODUCT.folder, 'config.json'), JSON.stringify({ output: { code: false } }));
    expect((await run(whole, 'analyze', whole)).exitCode).toBe(0);
    const without = (await run(whole, 'opportunities', '--detail', several.id.slice(0, 8))).output;
    expect(without).toContain('No code is kept: the repository’s configuration says so');
    expect(without).toContain(`     ${file}:${line}`);
    expect(without).not.toContain('▌');
  });

  it('accepts an opportunity by the 8-character ID shown in the list', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const target = opps.filter((o) => o.status === 'proposed').at(-1)!;
    const { exitCode } = await run(dir, 'opportunities', '--accept', target.id.slice(0, 8), '--reason', 'test');
    expect(exitCode).toBe(0);
    const after = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    expect(after.find((o) => o.id === target.id)!.status).toBe('accepted');
  });

  it('rejects as a false positive, which only a rejection can say', async () => {
    const opps = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
    const target = opps.find((o) => o.status === 'proposed')!;
    expect((await run(dir, 'opportunities', '--accept', target.id.slice(0, 8), '--false-positive')).exitCode).toBe(1);
    const { exitCode, output } = await run(dir, 'opportunities', '--reject', target.id.slice(0, 8), '--false-positive', '--reason', 'fixture');
    expect(exitCode).toBe(0);
    // Who makes the rule hears of it from the person alone: by the rule, never by the reason they wrote
    expect(output).toContain(`Is ${target.tags[0]} wrong for others too? Tell its makers: ${PRODUCT.source}/issues/new?template=wrong-rule.yml&rule=${target.tags[0]}`);
    expect(output).not.toContain('reason=');
    const after = await readJson<Opportunity[]>(join(dir, PRODUCT.folder, 'opportunities.json'));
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
    expect(output).toContain('Connections of: summarize');
    expect(output).toMatch(/Contained in.* \(1\)/);
  });

  it('graph --export writes the whole graph to one file: JSON with every record, or GraphML by the file\'s extension', async () => {
    const stats = (await run(dir, 'graph', '--stats')).output;
    const file = join(root, 'out', 'graph.json');
    const written = await run(dir, 'graph', '--export', file);
    expect(written.exitCode, written.output.slice(-300)).toBe(0);
    const exported = await readJson<{ project: string; entities: Array<{ id: string; properties: unknown; tags: unknown }>; relationships: Array<{ source_id: string; target_id: string }>; stats: { entity_count: number; relationship_count: number } }>(file);
    expect(exported.entities.length).toBeGreaterThan(0);
    expect(exported.stats).toMatchObject({ entity_count: exported.entities.length, relationship_count: exported.relationships.length });
    expect(stats).toContain(String(exported.entities.length));
    for (const e of exported.entities) {
      expect(typeof e.properties).toBe('object');
      expect(Array.isArray(e.tags)).toBe(true);
    }
    expect(written.output).toContain(`${exported.entities.length} entities and ${exported.relationships.length} relationships written to`);

    const graphml = join(root, 'out', 'graph.graphml');
    expect((await run(dir, 'graph', '--export', graphml)).exitCode).toBe(0);
    const xml = await readFile(graphml, 'utf-8');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.match(/<node id="/g)).toHaveLength(exported.entities.length);
    expect(xml.match(/<edge id="/g)).toHaveLength(exported.relationships.length);
    // --format says it whatever the file is called; a file of no known extension is JSON
    const named = join(root, 'out', 'graph.xml');
    expect((await run(dir, 'graph', '--export', named, '--format', 'graphml')).exitCode).toBe(0);
    expect(await readFile(named, 'utf-8')).toBe(xml);
    const plain = join(root, 'out', 'graph.txt');
    expect((await run(dir, 'graph', '--export', plain)).exitCode).toBe(0);
    expect((await readJson<typeof exported>(plain)).entities).toHaveLength(exported.entities.length);
  });

  it('has one way to take the graph away and none to write one: the snapshot and export commands are gone', async () => {
    const commands = createProgram().commands.map((c) => c.name());
    expect(commands).toContain('graph');
    expect(commands).not.toContain('snapshot');
    expect(commands).not.toContain('export');
    for (const args of [['snapshot', 'export'], ['snapshot', 'import', 'x.json'], ['export', 'create', 'findings']]) {
      await expect(run(dir, ...args), args.join(' ')).rejects.toThrow(/unknown command/);
    }
  });
});
