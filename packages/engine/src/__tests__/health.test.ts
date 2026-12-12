import { describe, it, expect } from 'vitest';
import { OpportunityCategorySchema } from '@recurrsive/core';
import { ANALYZER_DEFINITIONS, isOptIn } from '@recurrsive/analyzers';
import { CATEGORY_DIMENSION, healthIndex, scoreFindings } from '../health.js';
import { COVERAGE_NOT_RECORDED, coverageOf, coverageReport, describeCoverage, fullCoverage, isConclusive, storedCoverage } from '../coverage.js';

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
    expect(product).toMatchObject({ dimension: 'product', score: 82, findings: 2 });
    // a score is a score: no name of a maturity level is put on it
    expect(product).not.toHaveProperty('level');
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
      expect(d, d.dimension).toMatchObject({ score: null, findings: 0 });
      expect(d.rules.run).toBe(0);
      expect(d.rules.total).toBeGreaterThan(0);
    }
  });
});

describe('analysis coverage', () => {
  const allIds = ANALYZER_DEFINITIONS.map((a) => a.id);
  // the rules of an analysis that asks for nothing beyond the repository: a rule that reads evidence gathered only when asked for is no part of it
  const allRules = ANALYZER_DEFINITIONS.flatMap((a) => a.rules.filter((r) => !isOptIn(r)).map((r) => r.id));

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
    const ranRules = ANALYZER_DEFINITIONS.filter((a) => ran.includes(a.id)).flatMap((a) => a.rules.filter((r) => !isOptIn(r)).map((r) => r.id));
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

  it('keeps missing evidence apart from rules that were disabled', () => {
    const ruleId = 'reliability.defect-prone-file';
    const coverage = coverageOf({
      analyzers: { run: allIds, failed: [] },
      rulesRun: allRules.filter((id) => id !== ruleId),
      evidenceSkipped: [{
        ruleId,
        needId: 'git.history',
        state: 'unavailable',
        reason: 'Git history was not collected.',
      }],
    });
    expect(coverage.disabledRules).toEqual([]);
    expect(coverage.evidenceSkipped).toEqual([{
      ruleId, needId: 'git.history', state: 'unavailable', reason: 'Git history was not collected.',
    }]);
    expect(coverage.complete).toBe(false);
    expect(isConclusive(coverage)).toBe(false);
    // said once per missing thing, with the rules it stopped: never once per rule
    expect(describeCoverage(coverage)).toBe(`${allRules.length - 1} of ${allRules.length} rules ran; Git history was not collected.: ${ruleId}.`);
    const two = coverageOf({
      analyzers: { run: allIds, failed: [] },
      rulesRun: allRules.filter((id) => id !== ruleId && id !== 'architecture.hotspot'),
      evidenceSkipped: [
        { ruleId, needId: 'git.history', state: 'unavailable', reason: 'no git history was read' },
        { ruleId: 'architecture.hotspot', needId: 'git.history', state: 'unavailable', reason: 'no git history was read' },
      ],
    });
    expect(describeCoverage(two)).toBe(`${allRules.length - 2} of ${allRules.length} rules ran; no git history was read: architecture.hotspot, ${ruleId}.`);
    // the report spells its keys as the rest of the report does
    expect(coverageReport(coverage).evidence_skipped).toEqual([{ rule_id: ruleId, need_id: 'git.history', state: 'unavailable', reason: 'Git history was not collected.' }]);
  });

  it('rules that ran on part of what they read are said, and make an absence inconclusive', () => {
    const partial = coverageOf({
      analyzers: { run: allIds, failed: [] },
      rulesRun: allRules,
      evidencePartial: [
        { ruleId: 'architecture.hotspot', needId: 'git.history', reason: 'the git history read is shorter than its window' },
        { ruleId: 'architecture.change-coupling', needId: 'git.history', reason: 'the git history read is shorter than its window' },
      ],
    });
    // every rule ran, and that is not all there is to say
    expect(partial.complete).toBe(true);
    expect(isConclusive(partial)).toBe(false);
    expect(describeCoverage(partial)).toBe(`All ${allRules.length} rules ran; the git history read is shorter than its window: architecture.change-coupling, architecture.hotspot ran, but what they did not find was not checked.`);
    // the same thing missing, stopping one rule and shortening others: said once
    const both = coverageOf({
      analyzers: { run: allIds, failed: [] },
      rulesRun: allRules.filter((id) => id !== 'architecture.knowledge-concentration'),
      evidenceSkipped: [{ ruleId: 'architecture.knowledge-concentration', needId: 'git.history.complete-window', state: 'unavailable', reason: 'the git history read is shorter than its window' }],
      evidencePartial: [{ ruleId: 'architecture.hotspot', needId: 'git.history', reason: 'the git history read is shorter than its window' }],
    });
    expect(describeCoverage(both)).toBe(`${allRules.length - 1} of ${allRules.length} rules ran; the git history read is shorter than its window: architecture.knowledge-concentration did not run, and architecture.hotspot ran but what it did not find was not checked.`);
    expect(coverageReport(partial).evidence_partial.map((p) => p.rule_id)).toEqual(['architecture.change-coupling', 'architecture.hotspot']);
    expect(coverageReport(partial).conclusive).toBe(false);
  });

  it('an analysis stored before coverage was recorded is scored as then, and reported as not recorded', () => {
    expect(storedCoverage(undefined)).toEqual(fullCoverage());
    const partial = coverageOf({ analyzers: { run: ['security'], failed: [] }, rulesRun: [] });
    expect(storedCoverage(partial)).toBe(partial);
    // Its report claims nothing: not complete, not incomplete
    expect(coverageReport(undefined)).toEqual({
      recorded: false, complete: null, conclusive: null, rules: null, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], not_assessed: [], summary: COVERAGE_NOT_RECORDED,
    });
    expect(coverageReport(fullCoverage())).toMatchObject({ recorded: true, complete: true, conclusive: true, summary: `All ${allRules.length} rules ran.` });
    expect(coverageReport(partial)).toMatchObject({ recorded: true, complete: false, conclusive: true, not_run: allIds.filter((id) => id !== 'security') });
  });
});
