/**
 * How an opportunity states its problem: one statement per finding, a line
 * each, the first paragraph of what the finding says; past a few, the rest
 * are counted.
 */

import { describe, it, expect } from 'vitest';
import type { Finding } from '@recurrsive/core';
import { buildOpportunities } from '../builder.js';
import { SEVERITY_WEIGHT } from '../ranking.js';

const at = '2026-12-08T00:00:00.000Z';

function finding(n: number): Finding {
  const file = `src/file-${n}.ts`;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, analyzer_id: 'architecture', title: 'Oversized source files',
    description: `${file} has 1,${600 + n} lines.\n\nWhy it matters: Very large files usually hold several responsibilities.`,
    severity: 'low', category: 'architecture', evidence: [], locations: [{ file, start_line: 1, end_line: 1600 + n }],
    suggested_fix: 'Split along the responsibilities the file already has.', confidence: 0.9, tags: ['architecture.oversized-module'],
    metadata: { rule_id: 'architecture.oversized-module', rule_basis: 'Line count ≥ 1,500 for a product source file', confidence_basis: 'Line count ≥ 1,500 for a product source file; calibrated with this project\'s decisions (2 confirmed, 0 false positive)' }, created_at: at,
  };
}

const problemOf = (count: number): string[] =>
  buildOpportunities(Array.from({ length: count }, (_, i) => finding(i + 1)), { project: 'sample', now: at })[0]!.problem.split('\n');

describe('the problem an opportunity states', () => {
  it('is one statement per finding, a line each: the first paragraph of what the finding says', () => {
    expect(problemOf(1)).toEqual(['src/file-1.ts has 1,601 lines.']);
    expect(problemOf(3)).toEqual(['src/file-1.ts has 1,601 lines.', 'src/file-2.ts has 1,602 lines.', 'src/file-3.ts has 1,603 lines.']);
    expect(problemOf(5)).toHaveLength(5);
  });

  it('counts the rest past five, and never hides one statement to say that there is one more', () => {
    // Six findings: all six are stated. "…and 1 more." would take the line of the statement it hides.
    expect(problemOf(6)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `src/file-${n}.ts has 1,${600 + n} lines.`));
    expect(problemOf(7)).toEqual([...[1, 2, 3, 4, 5].map((n) => `src/file-${n}.ts has 1,${600 + n} lines.`), '…and 2 more.']);
    expect(problemOf(40).at(-1)).toBe('…and 35 more.');
    expect(problemOf(40)).toHaveLength(6);
  });
});

describe('the effort an opportunity estimates', () => {
  const withEffort = (count: number): Finding[] => Array.from({ length: count }, (_, i) => ({ ...finding(i + 1), metadata: { ...finding(i + 1).metadata, effort: { baseHours: 1, perOccurrenceHours: 0.5 } } }));
  const effortOf = (count: number) => { const [o] = buildOpportunities(withEffort(count), { project: 'sample', now: at }); return { ...o!.effort, made: o!.assumptions?.[0] }; };

  it('is the sum of the rule\'s terms, given at the precision an estimate has: the figure every surface and the ranking then carry', () => {
    // 1 h + 0.5 h × 695 = 348.5 h: an estimate of 350 h, and said to be about that
    expect(effortOf(695)).toMatchObject({ estimated_hours: 350, t_shirt: 'xl', made: 'Effort = 1h + 0.5h × 695 occurrences ≈ 350h (rule estimate, not measured).' });
    expect(effortOf(23)).toMatchObject({ estimated_hours: 13, t_shirt: 'm', made: 'Effort = 1h + 0.5h × 23 occurrences ≈ 13h (rule estimate, not measured).' });
  });

  it('is the sum itself where the sum already has that precision, and its size is the figure\'s', () => {
    expect(effortOf(1)).toMatchObject({ estimated_hours: 1.5, t_shirt: 'xs', made: 'Effort = 1h + 0.5h × 1 occurrence = 1.5h (rule estimate, not measured).' });
    expect(effortOf(4)).toMatchObject({ estimated_hours: 3, t_shirt: 's', made: 'Effort = 1h + 0.5h × 4 occurrences = 3h (rule estimate, not measured).' });
    // 80.5 h is an estimate of 81 h (XL); 159.5 h of 160 h
    expect(effortOf(159)).toMatchObject({ estimated_hours: 81, t_shirt: 'xl' });
    expect(effortOf(317)).toMatchObject({ estimated_hours: 160 });
  });
});

describe('the effort where one change settles several findings', () => {
  it('counts the change once for all of them, and an occurrence for each of the others', () => {
    const step = (key: string) => ({ key, says: 'Do it.', about: ['a'] });
    const effort = { baseHours: 0.5, perOccurrenceHours: 0.25 };
    const its = (n: number, ...keys: string[]): Finding => ({ ...finding(n), metadata: { ...finding(n).metadata, effort, ...(keys.length > 0 ? { steps: keys.map(step) } : {}) } });
    const made = (...findings: Finding[]) => { const [o] = buildOpportunities(findings, { project: 'sample', now: at }); return [o!.effort.estimated_hours, o!.assumptions![0]]; };
    // One command for three, one upgrade two of them wait for, and one finding alone
    expect(made(its(1, 'update'), its(2, 'update'), its(3, 'update'), its(4, 'kit'), its(5, 'kit', 'update'), its(6))).toEqual([1.3, 'Effort = 0.5h + 0.25h × 3 changes for 6 occurrences ≈ 1.3h (rule estimate, not measured).']);
    // As many changes as findings: nothing is shared, and nothing more is said
    expect(made(its(1, 'a'), its(2, 'b'))).toEqual([1, 'Effort = 0.5h + 0.25h × 2 occurrences = 1h (rule estimate, not measured).']);
  });
});

describe('how severe each place of an opportunity is', () => {
  const two = (n: number, severity: Finding['severity'], locations: Finding['locations']): Finding => ({ ...finding(n), severity, locations, metadata: { ...finding(n).metadata, occurrences: locations.length, problems: locations.length } });

  it('is said by the place when it is not the opportunity\'s, and the ranking counts each at its own', () => {
    const [o] = buildOpportunities([
      two(1, 'low', [{ file: 'a.ts', start_line: 1 }, { file: 'a.ts', start_line: 9 }]),
      two(2, 'critical', [{ file: 'b.ts', start_line: 1, severity: 'critical' }, { file: 'b.ts', start_line: 9, severity: 'high' }]),
    ], { project: 'sample', now: at });
    expect(o!.severity).toBe('critical');
    // The most severe finding first; its places as it said them, the other's as severe as it is
    expect(o!.locations.map((l) => [l.file, l.severity])).toEqual([['b.ts', 'critical'], ['b.ts', 'high'], ['a.ts', 'low'], ['a.ts', 'low']]);
    expect(o!.severity_total).toBe(SEVERITY_WEIGHT.critical + SEVERITY_WEIGHT.high + 2 * SEVERITY_WEIGHT.low);
  });

  it('is the opportunity\'s for every place of findings as severe as it, which then say nothing', () => {
    const [o] = buildOpportunities([two(1, 'low', [{ file: 'a.ts', start_line: 1 }]), two(2, 'low', [{ file: 'b.ts', start_line: 1 }])], { project: 'sample', now: at });
    expect(o!.locations.every((l) => l.severity === undefined)).toBe(true);
    expect(o!.severity_total).toBe(2 * SEVERITY_WEIGHT.low);
  });
});

describe('the rule an opportunity was built with', () => {
  it('is kept as the rule states it, apart from the confidence text a project\'s decisions calibrate', () => {
    const [o] = buildOpportunities([finding(1)], { project: 'sample', now: at });
    expect(o!.rule_basis).toBe('Line count ≥ 1,500 for a product source file');
    expect(o!.reasoning.reasoning_trace).toContain('calibrated with this project\'s decisions');
  });
});

describe('an opportunity\'s validation plan', () => {
  it('is the next analysis for a finding about the code, and what the rule says must change for one made from the history', () => {
    const [code] = buildOpportunities([finding(1), finding(2)], { project: 'sample', now: at });
    expect(code!.validation.steps[0]).toEqual({ description: 'Re-run the analysis; rule architecture.oversized-module reports 0 occurrences (currently 2).', type: 'automated_test' });
    expect(code!.validation.verified_by).toBe('next_analysis');
    // A rule that reads the history says, for each finding, what in the history has to change: no one analysis after a fix shows it
    const fromHistory = (n: number): Finding => ({ ...finding(n), metadata: { ...finding(n).metadata, verification: `src/file-${n}.ts: its counted commits leave the window by 2027-07-0${n}.` } });
    const [history] = buildOpportunities([fromHistory(1), fromHistory(2)], { project: 'sample', now: at });
    expect(history!.validation.steps.slice(0, 2)).toEqual([
      { description: 'src/file-1.ts: its counted commits leave the window by 2027-07-01.', type: 'monitoring' },
      { description: 'src/file-2.ts: its counted commits leave the window by 2027-07-02.', type: 'monitoring' },
    ]);
    expect(history!.validation.steps.some((s) => s.description.startsWith('Re-run the analysis'))).toBe(false);
    expect(history!.validation.verified_by).toBe('history');
  });

  it('says what no analysis sees of the fix, where its rule leaves something to a person', () => {
    const [left] = buildOpportunities([{ ...finding(1), metadata: { ...finding(1).metadata, check_yourself: 'Replace the credential.' } }], { project: 'sample', now: at });
    expect(left!.validation.check_yourself).toBe('Replace the credential.');
    expect(buildOpportunities([finding(1)], { project: 'sample', now: at })[0]!.validation).not.toHaveProperty('check_yourself');
  });
});
