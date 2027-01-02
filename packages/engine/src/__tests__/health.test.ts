import { describe, it, expect } from 'vitest';
import { OpportunityCategorySchema } from '#core';
import { ANALYZER_DEFINITIONS, isOptIn } from '#analyzers';
import { CATEGORY_DIMENSION, describeHealthSize, dimensionScore, healthIndex, healthOfWeight, sameHealthScale, scoreFindings, sizeFactor } from '../health.js';
import { COVERAGE_NOT_RECORDED, coverageOf, coverageReport, describeCoverage, describeUnreadable, fullCoverage, isConclusive, storedCoverage, UNREADABLE_KEPT } from '../coverage.js';

const f = (severity: string, category = 'security') => ({ severity, category }) as never;

describe('health index', () => {
  it('is 100 with no findings and falls with severity weights', () => {
    expect(scoreFindings([], undefined).overall).toBe(100);
    expect(scoreFindings([f('critical')], undefined).overall).toBe(95); // 100·e^(−10/200)
    expect(scoreFindings(Array.from({ length: 20 }, () => f('high')), undefined).overall).toBe(61); // 100 points
    expect(scoreFindings([f('info')], undefined).overall).toBe(100);
  });

  it('is never 100 while a finding weighs, however large the project', () => {
    for (const lines of [undefined, 20_000, 167_000, 10_000_000]) {
      expect(scoreFindings([f('medium'), f('low')], lines).overall, String(lines)).toBeLessThan(100);
      expect(dimensionScore(1, lines), String(lines)).toBeLessThan(100);
      expect(scoreFindings([f('info')], lines).overall).toBe(100); // no weight of its own: its dimension says that it is there
      expect(dimensionScore(0, lines)).toBe(100);
    }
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

describe('the health index over a project\'s size', () => {
  it('keeps the plain scale up to 20,000 lines of product code, and when the size was not recorded', () => {
    expect([sizeFactor(undefined), sizeFactor(0), sizeFactor(8_000), sizeFactor(20_000)]).toEqual([1, 1, 1, 1]);
    expect(healthOfWeight(100, undefined)).toBe(61);
    expect(healthOfWeight(100, 15_000)).toBe(61);
    expect(dimensionScore(10, 15_000)).toBe(dimensionScore(10, undefined));
  });

  it('divides a larger project\'s points over its size: the same density gives the same index at any size', () => {
    expect(sizeFactor(60_000)).toBe(3);
    expect(healthOfWeight(300, 60_000)).toBe(healthOfWeight(100, 20_000));
    expect(dimensionScore(30, 60_000)).toBe(dimensionScore(10, undefined));
    // Counted whole, a large system with 1,347 points read 0 whatever it fixed; over 390,000 lines it reads, and moves
    expect(healthOfWeight(1347, undefined)).toBe(0);
    expect(healthOfWeight(1347, 390_000)).toBe(71);
    expect(healthOfWeight(1347 - 200, 390_000)).toBeGreaterThan(healthOfWeight(1347, 390_000));
  });

  it('is what the analysis\'s coverage says the size is, on every surface that reads it', () => {
    const findings = Array.from({ length: 30 }, () => ({ severity: 'medium' as const, category: 'architecture' as const }));
    const small = healthIndex(findings, fullCoverage());
    const large = healthIndex(findings, { ...fullCoverage(), productLines: 60_000 });
    expect(small.overall).toBe(scoreFindings(findings, undefined).overall);
    expect(large.overall).toBe(scoreFindings(findings, 60_000).overall);
    expect(large.overall).toBeGreaterThan(small.overall);
    expect(large.dimensions.find((d) => d.dimension === 'architecture')!.score).toBe(dimensionScore(30, 60_000));
  });

  it('compares two indexes only on one scale: a change of scale is not a change of health', () => {
    // Both measured their size: a density each, comparable as the project grows
    expect(sameHealthScale(30_000, 390_000)).toBe(true);
    // Neither measured, or the measured one is within the scale's size: both at size 1
    expect(sameHealthScale(undefined, null)).toBe(true);
    expect(sameHealthScale(undefined, 12_000)).toBe(true);
    // One scored before its size was counted, the other divided over a larger size: two scales
    expect(sameHealthScale(undefined, 390_000)).toBe(false);
    expect(sameHealthScale(60_000, null)).toBe(false);
    expect(coverageReport({ ...fullCoverage(), productLines: 4_200 }).product_lines).toBe(4_200);
  });

  it('says the size it divided over, in one sentence every surface shows beside the formula', () => {
    expect(describeHealthSize(390_000)).toBe('This project has 390,000 lines of product code, so its size is 19.5.');
    expect(describeHealthSize(4_200)).toBe('This project has 4,200 lines of product code, so its size is 1.');
    expect(describeHealthSize(undefined)).toBe('This analysis did not record the size of its product code, so its size is 1.');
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

  it('names the files that could not be read, each once with why, however many there are', () => {
    const every = { analyzers: { run: allIds, failed: [] }, rulesRun: allRules };
    const two = coverageOf({
      ...every,
      unreadable: [{ file: 'src/b.ts', error: 'its code is nested more than 500 levels deep' }, { file: 'package.json', error: 'it is not JSON' }, { file: 'src/b.ts', error: 'it is not JSON' }, { file: 'src/b.ts', error: 'it is not JSON' }],
    });
    expect(two.unreadable).toEqual({ count: 2, files: [{ file: 'package.json', reason: 'it is not JSON' }, { file: 'src/b.ts', reason: 'its code is nested more than 500 levels deep; it is not JSON' }] });
    expect(coverageReport(two).unreadable).toEqual(two.unreadable);
    // Every rule ran, and that is not all there is to say
    expect(describeCoverage(two)).toBe(`All ${allRules.length} rules ran; 2 files could not be read: package.json (it is not JSON), src/b.ts (its code is nested more than 500 levels deep; it is not JSON).`);

    // A repository can hold thousands: the first are named, all are counted
    const many = coverageOf({ ...every, unreadable: Array.from({ length: 4000 }, (_, i) => ({ file: `data/${String(i).padStart(4, '0')}.json`, error: 'it is not JSON' })) });
    expect(many.unreadable?.count).toBe(4000);
    expect(many.unreadable?.files).toHaveLength(UNREADABLE_KEPT);
    expect(describeUnreadable(many)).toBe('4,000 files could not be read: data/0000.json (it is not JSON), data/0001.json (it is not JSON), data/0002.json (it is not JSON) and 3,997 more');

    expect(coverageOf({ ...every, unreadable: [] }).unreadable).toBeUndefined();
    expect(coverageReport(fullCoverage()).unreadable).toBeNull();
    expect(describeUnreadable(fullCoverage())).toBeUndefined();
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
      recorded: false, complete: null, conclusive: null, rules: null, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], not_asked: [], not_assessed: [], code: null, unreadable: null, product_lines: null, summary: COVERAGE_NOT_RECORDED,
    });
    expect(coverageReport(fullCoverage())).toMatchObject({ recorded: true, complete: true, conclusive: true, summary: `All ${allRules.length} rules ran.` });
    expect(coverageReport(partial)).toMatchObject({ recorded: true, complete: false, conclusive: true, not_run: allIds.filter((id) => id !== 'security') });
  });
});
