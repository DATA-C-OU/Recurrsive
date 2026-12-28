/**
 * What a change does to a finding, by one measure: how many places it has at
 * each severity or above. More at some level is what the change introduces,
 * judged at the most severe such level; fewer, with more at none, is what it
 * fixes.
 */

import { describe, expect, it } from 'vitest';
import { GateRulesSchema, type Finding, type Severity } from '@recurrsive/core';
import { changeLine, compareChange, type SideAnalysis } from '../change.js';

/** The default rules: fails at high or above, warns at medium. */
const GATE: Parameters<typeof compareChange>[2] = { rules: GateRulesSchema.parse({}), source: 'default' };

/** A finding of one file with places of these severities; as severe as the worst of them, and each says its own where they differ. */
function finding(id: string, places: Severity[], rule = 'security.shell-command-from-input'): Finding {
  const order: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
  const severity = order.find((s) => places.includes(s))!;
  const apart = places.some((s) => s !== severity);
  return {
    id, analyzer_id: 'security', title: 'Shell commands built from dynamic input', description: 'd', severity, category: 'security', evidence: [],
    locations: places.map((s, i) => ({ file: 'src/tools.ts', start_line: 3 + i, ...(apart ? { severity: s } : {}) })),
    confidence: 0.8, tags: [rule], metadata: { rule_id: rule, occurrences: places.length }, created_at: '2026-12-24T00:00:00.000Z',
  };
}
const side = (...findings: Finding[]): SideAnalysis => ({ findings, suppressions: [], notAssessed: {}, failed: [], nowhere: [] });
const said = (before: Severity[] | null, after: Severity[] | null) => {
  const { introduced, fixed, verdict } = compareChange(side(...(before ? [finding('f', before)] : [])), side(...(after ? [finding('f', after)] : [])), GATE, []);
  const line = (list: typeof introduced) => list.map((c) => `${c.gate ?? 'not judged'}: ${changeLine(c).split(' · `')[0]}`);
  return { introduced: line(introduced), fixed: line(fixed).map((l) => l.replace('not judged: ', '')), verdict };
};

describe('what a change does to a finding', () => {
  it('introduces one that is new, or has more places', () => {
    expect(said(null, ['high'])).toEqual({ introduced: ['fail: high · Shell commands built from dynamic input'], fixed: [], verdict: 'fail' });
    expect(said(['medium'], ['medium', 'medium']).introduced).toEqual(['warn: medium · Shell commands built from dynamic input (1 → 2)']);
  });

  it('introduces a place made more severe, though there are no more places than before: a new route into an old command', () => {
    expect(said(['high'], ['critical'])).toEqual({ introduced: ['fail: critical · Shell commands built from dynamic input'], fixed: [], verdict: 'fail' });
    expect(said(['critical', 'high'], ['critical', 'critical']).introduced).toEqual(['fail: critical · Shell commands built from dynamic input (1 → 2)']);
    expect(said(['medium', 'medium', 'medium'], ['high', 'medium', 'medium']).introduced).toEqual(['fail: high · Shell commands built from dynamic input (0 → 1 of its 3 places)']);
  });

  it('judges what it added at its own severity, not at that of what the finding already had', () => {
    // A critical place was there; the change adds one the gate only warns on
    const { introduced, verdict } = said(['critical'], ['critical', 'medium']);
    expect(introduced).toEqual(['warn: medium · Shell commands built from dynamic input (1 → 2)']);
    expect(verdict).toBe('pass');
  });

  it('fixes one that is gone, has fewer places, or has a place made less severe; and says how many of its places that is', () => {
    expect(said(['high'], null).fixed).toEqual(['high · Shell commands built from dynamic input']);
    expect(said(['high', 'high'], ['high']).fixed).toEqual(['high · Shell commands built from dynamic input (2 → 1)']);
    expect(said(['critical', 'high'], ['high', 'high'])).toEqual({ introduced: [], fixed: ['critical · Shell commands built from dynamic input (1 → 0 of its 2 places)'], verdict: 'pass' });
  });

  it('is what it introduces when it has more at one severity and fewer at another, and nothing when every level has as many', () => {
    expect(said(['critical'], ['high', 'high'])).toEqual({ introduced: ['fail: high · Shell commands built from dynamic input (1 → 2)'], fixed: [], verdict: 'fail' });
    expect(said(['critical', 'high'], ['high', 'critical'])).toEqual({ introduced: [], fixed: [], verdict: 'pass' });
  });
});
