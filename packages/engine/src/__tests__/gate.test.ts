/**
 * The gate on real analyses of the sample app (no mocks): the defaults, a
 * decision clearing it, a project's own rules read from its repository
 * (JSON and YAML), the most specific statement winning, rules that cannot be
 * read failing it, a rule the analysis does not have, and an analysis that
 * did not finish.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT, DEFAULT_GATE_RULES, GateRulesSchema, ProjectConfigSchema, plural, type Opportunity, type Severity } from '#core';
import { ANALYZER_DEFINITIONS } from '#analyzers';
import { placesOf, ruleOf } from '#opportunities';
import { analyzeProject, coverageOf, describeGateRules, describeGateVerdict, evaluateGate, fullCoverage, gateRulesOf, withFailOn } from '../index.js';
import type { AnalysisRun } from '../index.js';

const FIXTURE = join(__dirname, 'fixtures', 'sample-app');
const AT_OR_ABOVE: Record<Severity, Severity[]> = {
  critical: ['critical'], high: ['critical', 'high'], medium: ['critical', 'high', 'medium'],
  low: ['critical', 'high', 'medium', 'low'], info: ['critical', 'high', 'medium', 'low', 'info'],
};

let dir: string;
let run: AnalysisRun;

/** The project with this configuration file (and no other), analyzed. */
async function analysedWith(file: string, content: string): Promise<AnalysisRun> {
  await rm(join(dir, PRODUCT.folder), { recursive: true, force: true });
  await rm(join(dir, `${PRODUCT.id}.config.json`), { force: true });
  await mkdir(join(dir, PRODUCT.folder), { recursive: true });
  await writeFile(join(dir, file), content);
  return analyzeProject(dir, { gitHistory: false });
}

const ids = (opportunities: readonly Opportunity[], severities: readonly Severity[]): string[] =>
  opportunities.filter((o) => severities.includes(o.severity)).map((o) => o.id);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'gate-'));
  await cp(FIXTURE, dir, { recursive: true });
  run = await analyzeProject(dir, { gitHistory: false });
}, 60_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the gate, with the default rules', () => {
  it('a project that states no rules is judged by the defaults: fail on anything critical and on what the code added at high, warn on medium', () => {
    expect(run.gate).toEqual({ rules: DEFAULT_GATE_RULES, source: 'default' });
    expect(DEFAULT_GATE_RULES).toEqual({ fail_on: 'critical', fail_on_added: 'high', warn_on: 'medium', categories: {}, rules: {} });
  });

  it('a first analysis fails on what is critical, holds what is high where it is, and warns about the medium ones', () => {
    const verdict = evaluateGate({ opportunities: run.opportunities, coverage: run.coverage, inForce: run.gate });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.failing.map((h) => h.id)).toEqual(ids(run.opportunities, ['critical']));
    // Everything a first analysis finds was there: nothing of it was added, so what is high does not fail
    expect(verdict.held.map((h) => h.id)).toEqual(ids(run.opportunities, ['high']));
    expect(verdict.warnings.map((h) => h.id)).toEqual(ids(run.opportunities, ['medium']));
    expect(verdict.failing.length).toBeGreaterThan(0);
    expect(verdict.held.length).toBeGreaterThan(1);
    expect(verdict.warnings.length).toBeGreaterThan(2);
    expect(verdict.open).toBe(run.opportunities.length);
    expect(verdict.reasons).toEqual([`${plural(verdict.failing.length, 'open opportunity fails', 'open opportunities fail')} the gate (at or above "critical").`]);
    expect(verdict.notes).toHaveLength(1);
    expect(verdict.notes[0]).toContain('The gate did not assess');
    // Each hit says what judged it
    const first = verdict.failing[0]!;
    const opportunity = run.opportunities.find((o) => o.id === first.id)!;
    expect(first).toEqual({
      id: opportunity.id, title: opportunity.title, severity: opportunity.severity, category: opportunity.category,
      rule: ruleOf(opportunity), threshold: 'critical', stated_by: 'project', because: 'open',
    });
    expect(verdict.held[0]).toMatchObject({ threshold: 'high', stated_by: 'project', because: 'open' });
  });

  it('fails on what the code added to what was there, at the severity of the places it added', () => {
    const decided = run.opportunities.map((o): Opportunity => (o.severity === 'critical' ? { ...o, status: 'rejected' } : o));
    const high = decided.find((o) => o.severity === 'high' && o.locations.length > 0)!;
    const [place] = high.locations;
    const were = placesOf(high);
    const baseline = { critical: were[0]!, high: were[1]!, medium: were[2]!, low: were[3]!, info: were[4]! };
    const withMore = (added: Opportunity['locations'][number]): Opportunity[] => decided.map((o) => (o.id === high.id ? { ...o, baseline, locations: [...o.locations, added] } : o));
    // All of it was there: the gate passes, and says what it holds
    const there = evaluateGate({ opportunities: decided.map((o) => (o.id === high.id ? { ...o, baseline } : o)), coverage: run.coverage });
    expect(there.verdict).toBe('pass');
    expect(describeGateVerdict(there)).toBe(`The gate passes: ${there.held.length} open opportunities (at or above "high") were there when first found, and the code has added to none. ${there.warnings.length} warnings.`);
    // One place more, as severe as the opportunity: the code added to it
    const more = evaluateGate({ opportunities: withMore({ ...place!, severity: 'high' }), coverage: run.coverage });
    expect(more.verdict).toBe('fail');
    expect(more.failing).toEqual([expect.objectContaining({ id: high.id, threshold: 'high', because: 'added', places: { now: were[1]! + 1, were: were[1]!, in: [] } })]);
    // Where what was added is, when the analyses that saw it said so
    const where = evaluateGate({ opportunities: withMore({ ...place!, severity: 'high' }).map((o) => (o.id === high.id ? { ...o, added_in: ['src/new.ts'] } : o)), coverage: run.coverage });
    expect(where.failing[0]!.places).toEqual({ now: were[1]! + 1, were: were[1]!, in: ['src/new.ts'] });
    expect(more.reasons).toEqual(['The code added to 1 open opportunity since it was first found (at or above "high").']);
    expect(more.held.map((h) => h.id)).not.toContain(high.id);
    // One place more of low severity: added, and below what fails
    const low = evaluateGate({ opportunities: withMore({ ...place!, severity: 'low' }), coverage: run.coverage });
    expect(low.verdict).toBe('pass');
    expect(low.held.map((h) => h.id)).toContain(high.id);
    // A project that holds itself to all it holds says so with one threshold, and what was there fails too
    const all = evaluateGate({ opportunities: decided, coverage: run.coverage, inForce: withFailOn(run.gate, 'high') });
    expect(all.failing.map((h) => h.id)).toEqual(ids(decided.filter((o) => o.status !== 'rejected'), ['high']));
    expect(all.held).toEqual([]);
  });

  it('is cleared by decisions and verified fixes, and by nothing else: it reads open opportunities', () => {
    const decided = run.opportunities.map((o, i): Opportunity => {
      if (!AT_OR_ABOVE.high.includes(o.severity)) return o;
      return { ...o, status: i % 2 === 0 ? 'rejected' : 'validated' };
    });
    const verdict = evaluateGate({ opportunities: decided, coverage: run.coverage, inForce: run.gate });
    expect(verdict).toMatchObject({ verdict: 'pass', failing: [], reasons: [] });
    expect(verdict.open).toBe(run.opportunities.length - ids(run.opportunities, AT_OR_ABOVE.high).length);
    // A warning does not fail it
    expect(verdict.warnings.length).toBeGreaterThan(0);
    // Work in progress is still open: the problem is still there
    const accepted = run.opportunities.map((o): Opportunity => ({ ...o, status: 'accepted' }));
    expect(evaluateGate({ opportunities: accepted, coverage: run.coverage }).verdict).toBe('fail');
  });

  it('passes a project with nothing open, and says nothing', () => {
    expect(evaluateGate({ opportunities: [], coverage: fullCoverage() })).toEqual({
      verdict: 'pass', failing: [], held: [], warnings: [], reasons: [], notes: [], open: 0, in_force: { rules: DEFAULT_GATE_RULES, source: 'default' },
    });
  });

  it('cannot pass an analysis in which an analyzer failed, even with nothing open', () => {
    const incomplete = coverageOf({ analyzers: { run: ['performance'], failed: [{ id: 'security', error: 'parser crashed on a file' }] }, rulesRun: [] });
    const verdict = evaluateGate({ opportunities: [], coverage: incomplete });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.reasons).toEqual(['The analysis is incomplete (security: parser crashed on a file), so it cannot be said to pass.']);
    // Rules left out on purpose do not fail it: what ran, ran to the end
    const some = coverageOf({ analyzers: { run: ['security'], failed: [] }, rulesRun: [] });
    expect(evaluateGate({ opportunities: [], coverage: some }).verdict).toBe('pass');
    // Missing optional evidence is visible, but does not make an otherwise complete gate fail.
    const allAnalyzers = ANALYZER_DEFINITIONS.map((a) => a.id);
    const allRules = ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => r.id));
    const evidenceGap = coverageOf({
      analyzers: { run: allAnalyzers, failed: [] },
      rulesRun: allRules.filter((id) => id !== 'reliability.defect-prone-file'),
      evidenceSkipped: [{
        ruleId: 'reliability.defect-prone-file',
        needId: 'git.history',
        state: 'unavailable',
        reason: 'Git history was not collected.',
      }],
    });
    expect(evaluateGate({ opportunities: [], coverage: evidenceGap }).verdict).toBe('pass');
    expect(evaluateGate({ opportunities: [], coverage: evidenceGap }).notes[0]).toContain('reliability.defect-prone-file');
    // Both reasons are given when both hold
    expect(evaluateGate({ opportunities: run.opportunities, coverage: incomplete }).reasons).toHaveLength(2);
  });

  it('--fail-on is the one threshold of a run, for what was there and for what was added', () => {
    const critical = withFailOn(run.gate, 'critical');
    expect(critical).toEqual({ rules: { ...DEFAULT_GATE_RULES, fail_on: 'critical', fail_on_added: 'critical' }, source: 'run' });
    const verdict = evaluateGate({ opportunities: run.opportunities, coverage: run.coverage, inForce: critical });
    expect(verdict.failing.map((h) => h.id)).toEqual(ids(run.opportunities, ['critical']));
    expect(verdict.failing.every((h) => h.threshold === 'critical')).toBe(true);
    // Below the failing threshold, the warning one still applies
    expect(verdict.warnings.map((h) => h.id)).toEqual(ids(run.opportunities, ['high', 'medium']));
    expect(verdict.held).toEqual([]);
    // At "high" it is the gate that holds a project to all it holds, in rank order
    const high = evaluateGate({ opportunities: run.opportunities, coverage: run.coverage, inForce: withFailOn(run.gate, 'high') });
    expect(high.failing.map((h) => h.id)).toEqual(ids(run.opportunities, AT_OR_ABOVE.high));
    expect(high.reasons).toEqual([`${high.failing.length} open opportunities fail the gate (at or above "high").`]);
  });

  it('says in one sentence what the rules in force do', () => {
    expect(describeGateRules(run.gate)).toBe('Fails on what the code added to an open opportunity at "high" or above, and on any open opportunity at "critical" or above; warns at "medium" or above (the default rules).');
    expect(describeGateRules(withFailOn(run.gate, 'low'))).toBe('Fails on an open opportunity at "low" or above; warns at "medium" or above (this run\'s threshold).');
    expect(describeGateRules({ rules: GateRulesSchema.parse({ fail_on: 'none', fail_on_added: 'medium' }), source: 'repository' })).toBe('Fails on what the code added to an open opportunity at "medium" or above; warns at "medium" or above (the rules in the repository).');
    expect(describeGateRules({
      rules: GateRulesSchema.parse({ fail_on: 'critical', warn_on: 'none', categories: { security: { fail_on: 'medium' } }, rules: { 'security.sql-injection': { fail_on: 'low' } } }),
      source: 'repository', file: `${PRODUCT.folder}/config.json`,
    })).toBe(`Fails on an open opportunity at "critical" or above; warns at nothing; security, security.sql-injection have their own thresholds (the rules in ${PRODUCT.folder}/config.json).`);
  });
});

describe('the gate, with the project\'s own rules', () => {
  it('reads them from the repository\'s configuration, and the most specific statement wins', async () => {
    const security = run.opportunities.filter((o) => o.category === 'security');
    const spared = security.find((o) => o.severity === 'critical')!;
    const rules = {
      fail_on: 'critical', warn_on: 'high',
      categories: { security: { fail_on: 'medium' }, documentation: { fail_on: 'none', warn_on: 'none' } },
      rules: { [ruleOf(spared)]: { fail_on: 'none' } },
    };
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, JSON.stringify({ version: '1', project: { name: 'sample' }, gate: rules }));
    // A stated `fail_on` is the project's one threshold, for what the code added too
    expect(own.gate).toEqual({ rules: { ...rules, fail_on_added: 'critical' }, source: 'repository', file: `${PRODUCT.folder}/config.json` });
    // The same findings: the rules judge, they do not change what is found
    expect(own.opportunities.map((o) => o.id)).toEqual(run.opportunities.map((o) => o.id));

    const verdict = evaluateGate({ opportunities: own.opportunities, coverage: own.coverage, inForce: own.gate });
    const failing = new Map(verdict.failing.map((h) => [h.id, h]));
    for (const o of own.opportunities) {
      const expected = o.id === spared.id ? false
        : o.category === 'security' ? AT_OR_ABOVE.medium.includes(o.severity)
          : o.category === 'documentation' ? false
            : o.severity === 'critical';
      expect(failing.has(o.id), `${o.title} (${o.category}, ${o.severity})`).toBe(expected);
    }
    // A security opportunity is judged by its category's threshold, and says so
    const medium = security.find((o) => o.severity === 'medium' && o.id !== spared.id);
    if (medium) expect(failing.get(medium.id)).toMatchObject({ threshold: 'medium', stated_by: 'category' });
    // The rule that fails on nothing still warns by its category's or the project's statement (a critical one reaches "high")
    expect(verdict.warnings.find((h) => h.id === spared.id)).toMatchObject({ threshold: 'high', stated_by: 'project' });
    // The sentence names a threshold only when one judged every hit
    const thresholds = new Set(verdict.failing.map((h) => h.threshold));
    expect(verdict.reasons).toEqual([`${verdict.failing.length} open opportunities fail the gate${thresholds.size === 1 ? ` (at or above "${[...thresholds][0]}")` : ''}.`]);
    expect(verdict.notes).toHaveLength(1);
    expect(verdict.notes[0]).toContain('The gate did not assess');
  });

  it('reads YAML as it reads JSON', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.yaml`, 'version: "1"\nproject:\n  name: sample\ngate:\n  fail_on: none\n  warn_on: critical\n');
    expect(own.gate).toEqual({ rules: { fail_on: 'none', fail_on_added: 'none', warn_on: 'critical', categories: {}, rules: {} }, source: 'repository', file: `${PRODUCT.folder}/config.yaml` });
    const verdict = evaluateGate({ opportunities: own.opportunities, coverage: own.coverage, inForce: own.gate });
    // Nothing fails a gate that fails on nothing
    expect(verdict).toMatchObject({ verdict: 'pass', failing: [] });
    expect(verdict.warnings.map((h) => h.id)).toEqual(ids(own.opportunities, ['critical']));
  });

  it('a file may state its gate rules and nothing else', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, JSON.stringify({ gate: { fail_on: 'critical' } }));
    expect(own.gate).toEqual({ rules: { ...DEFAULT_GATE_RULES, fail_on: 'critical', fail_on_added: 'critical' }, source: 'repository', file: `${PRODUCT.folder}/config.json` });
    expect(own.facts.name).toBe(run.facts.name);
  });

  it('a configuration without a gate section leaves the defaults in force', async () => {
    const own = await analysedWith(`${PRODUCT.id}.config.json`, JSON.stringify({ version: '1', project: { name: 'sample' } }));
    expect(own.gate).toEqual({ rules: DEFAULT_GATE_RULES, source: 'default' });
  });

  it('a misspelled key is an error, never dropped: the gate fails and says what is wrong', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, JSON.stringify({ version: '1', project: { name: 'sample' }, gate: { failOn: 'critical' } }));
    expect(own.gate.source).toBe('repository');
    expect(own.gate.problem).toMatch(new RegExp(`^\\.${PRODUCT.id}/config\\.json is not valid: gate: .*failOn`));
    const verdict = evaluateGate({ opportunities: [], coverage: own.coverage, inForce: own.gate });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.reasons).toEqual([`The project's gate rules could not be read (${own.gate.problem}), so it cannot be said to pass.`]);
    // A value outside the vocabulary likewise
    expect(ProjectConfigSchema.safeParse({ project: { name: 'x' }, gate: { fail_on: 'severe' } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ project: { name: 'x' }, gate: { categories: { style: { fail_on: 'low' } } } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ project: { name: 'x' }, gate: { rules: { 'a.b': { block: true } } } }).success).toBe(false);
  });

  it('a file that is not JSON fails it the same way', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, '{ "gate": ');
    expect(own.gate.problem).toMatch(new RegExp(`^\\.${PRODUCT.id}/config\\.json could not be read: `));
    expect(evaluateGate({ opportunities: [], coverage: own.coverage, inForce: own.gate }).verdict).toBe('fail');
    expect(await gateRulesOf(dir)).toEqual(own.gate);
  });

  it('a rule the analysis does not have is said, and gates nothing', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, JSON.stringify({
      version: '1', project: { name: 'sample' }, gate: { fail_on: 'none', warn_on: 'none', rules: { 'security.no-such-rule': { fail_on: 'low' } } },
    }));
    const verdict = evaluateGate({ opportunities: own.opportunities, coverage: own.coverage, inForce: own.gate });
    expect(verdict).toMatchObject({ verdict: 'pass', failing: [], warnings: [] });
    expect(verdict.notes[0]).toBe('The gate\'s rules name "security.no-such-rule", which is no rule of this analysis: it gates nothing.');
    expect(verdict.notes[1]).toContain('The gate did not assess');
  });

  it('a rule that is gone is said with the one that took its place', async () => {
    const own = await analysedWith(`${PRODUCT.folder}/config.json`, JSON.stringify({
      version: '1', project: { name: 'sample' }, gate: { fail_on: 'none', warn_on: 'none', rules: { 'performance.blocking-io-in-async': { fail_on: 'low' } } },
    }));
    expect(evaluateGate({ opportunities: own.opportunities, coverage: own.coverage, inForce: own.gate }).notes[0])
      .toBe('The gate\'s rules name "performance.blocking-io-in-async" ("performance.blocking-work" took its place), which is no rule of this analysis: it gates nothing.');
  });
});

describe('the gate over rules that ran on part of what they read', () => {
  it('passes on what they found and says what they could not check', () => {
    const coverage = coverageOf({
      analyzers: { run: ANALYZER_DEFINITIONS.map((a) => a.id), failed: [] },
      rulesRun: ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => r.id)),
      evidencePartial: [{ ruleId: 'architecture.hotspot', needId: 'git.history', reason: 'the git history read is shorter than its window' }],
    });
    const verdict = evaluateGate({ opportunities: [], coverage });
    expect(verdict.verdict).toBe('pass');
    expect(verdict.notes).toEqual(['The gate assessed architecture.hotspot, but the git history read is shorter than its window: an opportunity it did not find was not checked; see analysis coverage.']);
  });
});
