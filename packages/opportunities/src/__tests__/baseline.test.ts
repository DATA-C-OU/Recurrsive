/**
 * What was there, and what the code added to it: the baseline every
 * opportunity keeps through the analyses that follow its first.
 */

import { describe, it, expect } from 'vitest';
import type { Opportunity, OpportunityStatus, Severity } from '#core';
import { addedTo } from '../baseline.js';
import { reconcileOpportunities, type ReconcileScope } from '../outcomes.js';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-27T00:00:00.000Z';

/** An opportunity of the rule `id` with a place at each of `severities`, one file a place. */
function opp(id: string, severities: readonly Severity[], more: Partial<Opportunity> = {}): Opportunity {
  return {
    id, title: id, type: 'risk', category: 'reliability', severity: severities.includes('high') ? 'high' : 'medium', problem: '', evidence: [], recommendation: '',
    expected_impact: { summary: '', metrics: [], affected_services: [] }, confidence: 0.85,
    effort: { t_shirt: 'xs', estimated_hours: 1, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: `rule:${id}` },
    locations: severities.map((severity, i) => ({ file: `src/${i}.ts`, start_line: 1, severity })),
    related: [], status: 'proposed', tags: [id], created_at: T0, updated_at: T0, ...more,
  };
}

const medium = (n: number): Severity[] => Array.from({ length: n }, () => 'medium');
const at = (high: number, mediumOrAbove: number): Opportunity['baseline'] => ({ critical: 0, high, medium: mediumOrAbove, low: mediumOrAbove, info: mediumOrAbove });

/** The same rule, by the same engine, looked both times. */
const SAME: ReconcileScope = { sameEngine: true, ranBefore: new Set(['a']) };

/** One analysis after another, each judged against what the one before left. */
function after(runs: ReadonlyArray<readonly [Opportunity[], ReconcileScope]>): Opportunity | undefined {
  let kept: Opportunity[] = [];
  for (const [found, scope] of runs) kept = reconcileOpportunities(kept, found, T1, scope).opportunities;
  return kept.find((o) => o.id === 'a');
}

describe('what was there, and what the code added', () => {
  it('everything a first analysis finds was there', () => {
    const first = after([[[opp('a', medium(3))], { sameEngine: false }]])!;
    expect(first.baseline).toEqual(at(0, 3));
    expect(addedTo(first)).toBeNull();
    // One kept before a baseline was recorded says the same: all it has was there
    expect(addedTo(opp('a', medium(3)))).toBeNull();
  });

  it('a place more, found by the same rule and engine, is what the code added', () => {
    const grown = after([[[opp('a', medium(3))], {}], [[opp('a', medium(4))], SAME]])!;
    expect(grown.baseline).toEqual(at(0, 3));
    expect(addedTo(grown)).toEqual({ severity: 'medium', now: 4, were: 3, in: ['src/3.ts'] });
    expect(grown.added_in).toEqual(['src/3.ts']);
  });

  it('fixing takes from what was added first, then lowers what was there: it never rises by a change to the code', () => {
    const start: ReadonlyArray<readonly [Opportunity[], ReconcileScope]> = [[[opp('a', medium(3))], {}], [[opp('a', medium(4))], SAME]];
    const back = after([...start, [[opp('a', medium(3))], SAME]])!;
    expect(back.baseline).toEqual(at(0, 3));
    expect(addedTo(back)).toBeNull();
    const fewer = after([...start, [[opp('a', medium(2))], SAME]])!;
    expect(fewer.baseline).toEqual(at(0, 2));
    const again = after([...start, [[opp('a', medium(2))], SAME], [[opp('a', medium(3))], SAME]])!;
    expect(again.baseline).toEqual(at(0, 2));
    expect(addedTo(again)).toEqual({ severity: 'medium', now: 3, were: 2, in: ['src/2.ts'] });
    // Once it has no more than were there, nothing says where an addition is
    expect(back.added_in).toBeUndefined();
    expect(fewer.added_in).toBeUndefined();
  });

  it('a place made more severe was added at that severity, with as many places as before', () => {
    const worse = after([[[opp('a', medium(3))], {}], [[opp('a', ['high', 'medium', 'medium'])], SAME]])!;
    expect(worse.baseline).toEqual(at(0, 3));
    expect(addedTo(worse)).toEqual({ severity: 'high', now: 1, were: 0, in: [] });
  });

  it('what a rule that ran before finds for the first time, the code added', () => {
    const later = after([[[], {}], [[opp('a', medium(2))], SAME]])!;
    expect(later.baseline).toEqual(at(0, 0));
    expect(addedTo(later)).toEqual({ severity: 'medium', now: 2, were: 0, in: ['src/0.ts', 'src/1.ts'] });
  });

  it('what is found for the first time by a rule that did not run before, or by another version, was there', () => {
    for (const scope of [{ sameEngine: true, ranBefore: new Set(['other']) }, { sameEngine: false, ranBefore: new Set(['a']) }, { sameEngine: true }] satisfies ReconcileScope[]) {
      const seen = after([[[], {}], [[opp('a', medium(2))], scope]])!;
      expect(seen.baseline).toEqual(at(0, 2));
      expect(addedTo(seen)).toBeNull();
    }
  });

  it('a count that rose with no change to the code raises what was there with it, and keeps what the code had added', () => {
    // Another version sees more of what was there
    const recounted = after([[[opp('a', medium(3))], {}], [[opp('a', medium(10))], { sameEngine: false, ranBefore: new Set(['a']) }]])!;
    expect(recounted.baseline).toEqual(at(0, 10));
    // The rule states something else than it did
    const changed = after([[[opp('a', medium(3), { rule_basis: 'as it was' })], {}], [[opp('a', medium(5), { rule_basis: 'as it is' })], SAME]])!;
    expect(changed.baseline).toEqual(at(0, 5));
    // One place the code added before stays added through it
    const kept = after([[[opp('a', medium(2))], {}], [[opp('a', medium(3))], SAME], [[opp('a', medium(10))], { sameEngine: false, ranBefore: new Set(['a']) }]])!;
    expect(kept.baseline).toEqual(at(0, 9));
    expect(addedTo(kept)).toEqual({ severity: 'medium', now: 10, were: 9, in: ['src/2.ts'] });
  });

  it('a rule that reads the history adds with time, never by the code', () => {
    const scope: ReconcileScope = { ...SAME, leaveWithTime: new Set(['a']) };
    const churned = after([[[opp('a', medium(3))], {}], [[opp('a', medium(5))], scope]])!;
    expect(churned.baseline).toEqual(at(0, 5));
    expect(after([[[], {}], [[opp('a', medium(2))], scope]])!.baseline).toEqual(at(0, 2));
  });

  it('a rule that reads what is outside the repository shows what the code added in the files that changed', () => {
    const lock = (n: number, hash: string): Opportunity => opp('a', medium(n), { locations: Array.from({ length: n }, () => ({ file: 'pnpm-lock.yaml', severity: 'medium' as const })), found_in: { 'pnpm-lock.yaml': hash } });
    const scope = (hash: string): ReconcileScope => ({ ...SAME, readOutside: new Set(['a']), files: new Map([['pnpm-lock.yaml', { hash, ours: true }]]) });
    // An advisory published on a package the project already had: the lockfile is as it was
    const published = after([[[lock(2, 'one')], {}], [[lock(3, 'one')], scope('one')]])!;
    expect(published.baseline).toEqual(at(0, 3));
    expect(addedTo(published)).toBeNull();
    // A package installed with a known vulnerability: the lockfile changed, and holds one more
    const installed = after([[[lock(2, 'one')], {}], [[lock(3, 'two')], scope('two')]])!;
    expect(installed.baseline).toEqual(at(0, 2));
    expect(addedTo(installed)).toEqual({ severity: 'medium', now: 3, were: 2, in: ['pnpm-lock.yaml'] });
  });

  it('what comes back after a verified fix was added, all of it; under a rule that changed, it was there', () => {
    const fixed = (status: OpportunityStatus, more: Partial<Opportunity> = {}): Opportunity => opp('a', medium(2), { status, baseline: at(0, 2), ...more });
    const back = reconcileOpportunities([fixed('validated')], [opp('a', medium(2))], T1, SAME).opportunities[0]!;
    expect(back).toMatchObject({ status: 'proposed', baseline: at(0, 0) });
    const seenAgain = reconcileOpportunities([fixed('archived', { resolution: 'no_longer_detected' })], [opp('a', medium(2))], T1, SAME).opportunities[0]!;
    expect(seenAgain.baseline).toEqual(at(0, 0));
    const otherRule = reconcileOpportunities([fixed('validated', { rule_basis: 'as it was' })], [opp('a', medium(2), { rule_basis: 'as it is' })], T1, SAME).opportunities[0]!;
    expect(otherRule.baseline).toEqual(at(0, 2));
  });

  it('more places of what a person rejected as a false positive were added to the places that judgment was of', () => {
    const rejected = opp('a', medium(2), { status: 'rejected', false_positive: true, decision_reason: 'not reachable' });
    const more = reconcileOpportunities([rejected], [opp('a', medium(3))], T1, SAME).opportunities[0]!;
    expect(more).toMatchObject({ status: 'proposed', baseline: at(0, 2) });
    expect(addedTo(more)).toEqual({ severity: 'medium', now: 3, were: 2, in: ['src/2.ts'] });
  });
});
