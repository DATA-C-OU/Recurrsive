/**
 * How an opportunity states its problem: one statement per finding, a line
 * each, the first paragraph of what the finding says; past a few, the rest
 * are counted.
 */

import { describe, it, expect } from 'vitest';
import type { Finding } from '@recurrsive/core';
import { buildOpportunities } from '../builder.js';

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
});
