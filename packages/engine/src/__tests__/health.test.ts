import { describe, it, expect } from 'vitest';
import { OpportunityCategorySchema } from '@recurrsive/core';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';
import { CATEGORY_DIMENSION, healthIndex, scoreFindings } from '../health.js';
import { COVERAGE_NOT_RECORDED, coverageOf, coverageReport, describeCoverage, fullCoverage, isConclusive, storedCoverage } from '../coverage.js';
import { severityGate } from '../gate.js';

const f = (severity: string, category = 'security') => ({ severity, category }) as never;

describe('health index', () => {
  it('is 100 with no findings and falls with severity points', () => {
    expect(scoreFindings([]).overall).toBe(100);
    expect(scoreFindings([f('critical')]).overall).toBe(95); // 100·e^(−10/200)
    expect(scoreFindings(Array.from({ length: 20 }, () => f('high'))).overall).toBe(61); // 100 points
    expect(scoreFindings([f('info')]).overall).toBe(100);
  });

  it('maps every rule category to a dimension', () => {
    for (const category of OpportunityCategorySchema.options) expect(CATEGORY_DIMENSION[category], category).toBeDefined();
  });

  it('scores each dimension from its finding count, with its level and the rules it was measured with', () => {
    const index = healthIndex([f('low', 'ux'), f('low', 'accessibility'), f('medium', 'privacy')], fullCoverage());
    const product = index.dimensions.find((d) => d.dimension === 'product')!;
    expect(product).toMatchObject({ dimension: 'product', score: 82, level: 'optimizing', findings: 2 });
    expect(product.rules.run).toBe(product.rules.total);
    expect(index.dimensions.find((d) => d.dimension === 'security')?.findings).toBe(1);
    expect(index.dimensions).toHaveLength(9);
    expect(index.complete).toBe(true);
  });

  it('a dimension none of whose rules ran has no score: not measured is not 100', () => {
    // Only the security analyzer ran
    const security = ANALYZER_DEFINITIONS.find((a) => a.id === 'security')!;
    const coverage = coverageOf({ analyzers: { run: ['security'], failed: [] }, rulesRun: security.rules.map((r) => r.id) });
    const index = healthIndex([f('high', 'security')], coverage);
    expect(index.complete).toBe(false);
    const measured = index.dimensions.filter((d) => d.score !== null).map((d) => d.dimension);
    expect(measured).toEqual(['security']);
    for (const d of index.dimensions.filter((x) => x.dimension !== 'security')) {
      expect(d, d.dimension).toMatchObject({ score: null, level: null, findings: 0 });
      expect(d.rules.run).toBe(0);
      expect(d.rules.total).toBeGreaterThan(0);
    }
  });
});

describe('analysis coverage', () => {
  const allIds = ANALYZER_DEFINITIONS.map((a) => a.id);
  const allRules = ANALYZER_DEFINITIONS.flatMap((a) => a.rules.map((r) => r.id));

  it('is complete when every rule ran, and says so in one sentence', () => {
    const coverage = fullCoverage();
    expect(coverage.complete).toBe(true);
    expect(coverage.rules).toEqual({ run: allRules.length, total: allRules.length });
    expect(coverage.failed).toEqual([]);
    expect(coverage.notRun).toEqual([]);
    expect(coverage.disabledRules).toEqual([]);
    expect(describeCoverage(coverage)).toBe(`All ${allRules.length} rules ran.`);
    expect(isConclusive(coverage)).toBe(true);
    // Every rule reports to a dimension, and every dimension has rules
    expect(Object.values(coverage.dimensions).reduce((n, d) => n + d.total, 0)).toBe(allRules.length);
    for (const [dimension, d] of Object.entries(coverage.dimensions)) expect(d.total, dimension).toBeGreaterThan(0);
  });

  it('keeps apart an analyzer that failed, one left out and a rule turned off', () => {
    const [failed, leftOut, ...ran] = allIds;
    const ranRules = ANALYZER_DEFINITIONS.filter((a) => ran.includes(a.id)).flatMap((a) => a.rules.map((r) => r.id));
    const off = ranRules[0]!;
    const coverage = coverageOf({ analyzers: { run: ran, failed: [{ id: failed!, error: 'boom' }] }, rulesRun: ranRules.slice(1) });
    expect(coverage.complete).toBe(false);
    expect(coverage.failed).toEqual([{ id: failed, error: 'boom' }]);
    expect(coverage.notRun).toEqual([leftOut]);
    expect(coverage.disabledRules).toEqual([off]);
    expect(coverage.rules.run).toBe(ranRules.length - 1);
    const sentence = describeCoverage(coverage);
    expect(sentence).toContain(`${ranRules.length - 1} of ${allRules.length} rules ran`);
    expect(sentence).toContain(`failed: ${failed}`);
    expect(sentence).toContain(`left out: ${leftOut}`);
    expect(sentence).toContain(`turned off: ${off}`);
    // Nothing may be concluded from the silence of an analyzer that failed
    expect(isConclusive(coverage)).toBe(false);
    expect(isConclusive(coverageOf({ analyzers: { run: ran, failed: [] }, rulesRun: ranRules }))).toBe(true);
  });

  it('an analysis stored before coverage was recorded is scored as then, and reported as not recorded', () => {
    expect(storedCoverage(undefined)).toEqual(fullCoverage());
    const partial = coverageOf({ analyzers: { run: ['security'], failed: [] }, rulesRun: [] });
    expect(storedCoverage(partial)).toBe(partial);
    // Its report claims nothing: not complete, not incomplete
    expect(coverageReport(undefined)).toEqual({
      recorded: false, complete: null, conclusive: null, rules: null, failed: [], not_run: [], disabled_rules: [], summary: COVERAGE_NOT_RECORDED,
    });
    expect(coverageReport(fullCoverage())).toMatchObject({ recorded: true, complete: true, conclusive: true, summary: `All ${allRules.length} rules ran.` });
    expect(coverageReport(partial)).toMatchObject({ recorded: true, complete: false, conclusive: true, not_run: allIds.filter((id) => id !== 'security') });
  });
});

describe('the gate', () => {
  it('passes when nothing at or above the severity was found by an analysis that finished', () => {
    expect(severityGate([f('medium'), f('low')], fullCoverage(), 'high')).toEqual({ passed: true, failing: 0, reasons: [] });
    // Rules left out on purpose do not fail it: what ran, ran to the end
    const some = coverageOf({ analyzers: { run: ['security'], failed: [] }, rulesRun: [] });
    expect(severityGate([], some, 'high').passed).toBe(true);
  });

  it('fails on findings at or above the severity, and says how many', () => {
    const verdict = severityGate([f('critical'), f('high'), f('medium')], fullCoverage(), 'high');
    expect(verdict).toEqual({ passed: false, failing: 2, reasons: ['2 finding(s) at or above "high".'] });
  });

  it('cannot pass an analysis in which an analyzer failed, even with no finding at all', () => {
    const incomplete = coverageOf({ analyzers: { run: [], failed: [{ id: 'security', error: 'parser crashed on a file' }] }, rulesRun: [] });
    const verdict = severityGate([], incomplete, 'critical');
    expect(verdict.passed).toBe(false);
    expect(verdict.failing).toBe(0);
    expect(verdict.reasons).toEqual(['The analysis is incomplete (security: parser crashed on a file), so it cannot be said to pass.']);
    // Both reasons are given when both hold
    expect(severityGate([f('critical')], incomplete, 'critical').reasons).toHaveLength(2);
  });
});
