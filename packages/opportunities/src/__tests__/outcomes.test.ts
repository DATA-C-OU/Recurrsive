import { describe, it, expect } from 'vitest';
import type { Opportunity, OpportunityStatus } from '@recurrsive/core';
import { calibratedPrecision } from '@recurrsive/core';
import { reconcileOpportunities, ruleFeedback } from '../outcomes.js';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-27T00:00:00.000Z';

function opp(id: string, occurrences: number, status: OpportunityStatus = 'proposed', reason?: string): Opportunity {
  return {
    id, title: id, type: 'risk', category: 'reliability', severity: 'medium', problem: '', evidence: [], recommendation: '',
    expected_impact: { summary: '', metrics: [], affected_services: [] }, confidence: 0.85,
    effort: { t_shirt: 'xs', estimated_hours: 1, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: `rule:${id}`, supporters: [], dissenters: [], consensus_score: 1 },
    locations: Array.from({ length: occurrences }, (_, i) => ({ file: `src/${i}.ts`, start_line: 1 })),
    related: [], status, tags: [id], created_at: T0, updated_at: T0, ...(reason ? { decision_reason: reason } : {}),
  };
}

describe('reconcileOpportunities', () => {
  it('carries decisions over to the new run', () => {
    const r = reconcileOpportunities([opp('a', 3, 'accepted', 'do it this sprint')], [opp('a', 3)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'accepted', decision_reason: 'do it this sprint', created_at: T0 });
  });

  it('validates implemented opportunities whose rule no longer fires', () => {
    const r = reconcileOpportunities([opp('a', 4, 'implemented')], [], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'validated', validated_at: T1, resolution: 'verified' });
    expect(r.opportunities[0]!.actual_impact?.summary).toContain('4 → 0');
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'validated', before: 4, after: 0, at: T1 }]);
  });

  it('records partial progress and keeps the status', () => {
    const r = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 2)], T1);
    expect(r.opportunities[0]!.status).toBe('in_progress');
    expect(r.opportunities[0]!.actual_impact?.metrics[0]).toMatchObject({ current_value: 2, direction: 'decrease', change_percent: -60 });
    expect(r.outcomes[0]!.kind).toBe('progress');
  });

  it('reopens validated opportunities that regress', () => {
    const r = reconcileOpportunities([opp('a', 0, 'validated')], [opp('a', 1)], T1);
    expect(r.opportunities[0]!.status).toBe('proposed');
    expect(r.opportunities[0]!.decision_reason).toMatch(/^Regressed/);
    expect(r.outcomes[0]!.kind).toBe('regressed');
  });

  it('archives issues that stop firing without a tracked change, without counting them as fixes', () => {
    const r = reconcileOpportunities([opp('a', 2), opp('b', 1, 'rejected', 'false positive')], [], T1);
    const a = r.opportunities.find((o) => o.id === 'a')!;
    expect(a).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(a.decision_reason).toMatch(/No longer detected .* Not counted as a fix/);
    expect(a.actual_impact).toBeUndefined();
    expect(r.opportunities.find((o) => o.id === 'b')!.status).toBe('rejected');
    expect(r.outcomes.map((o) => o.kind)).toEqual(['resolved_untracked']);
  });

  it('reopens a no-longer-detected opportunity that fires again, without calling it a regression', () => {
    const first = reconcileOpportunities([opp('a', 2)], [], T0);
    const again = reconcileOpportunities(first.opportunities, [opp('a', 1)], T1);
    expect(again.opportunities[0]).toMatchObject({ status: 'proposed' });
    expect(again.opportunities[0]!.resolution).toBeUndefined();
    expect(again.outcomes[0]!.kind).toBe('new');
  });

  it("keeps a person's archive decision while the rule still fires", () => {
    const r = reconcileOpportunities([opp('a', 3, 'archived', 'not worth it here')], [opp('a', 3)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', decision_reason: 'not worth it here' });
    expect(r.outcomes).toEqual([]);
  });

  it('reclassifies legacy "validated" records that were never tracked fixes', () => {
    const legacy = { ...opp('a', 0, 'validated', 'Resolved without being tracked: the rule no longer fires.'), actual_impact: { summary: 'Verified by re-analysis: 3 → 0 occurrence(s).', metrics: [], affected_services: [] } };
    const r = reconcileOpportunities([legacy], [], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
    expect(r.opportunities[0]!.actual_impact).toBeUndefined();
  });

  it('reports genuinely new opportunities', () => {
    expect(reconcileOpportunities([], [opp('a', 1)], T1).outcomes[0]!.kind).toBe('new');
  });
});

describe('reconcileOpportunities: what the analysis did not check', () => {
  it('an opportunity whose rule did not run is carried over unchanged: neither fixed nor gone', () => {
    const previous = [opp('a', 4, 'implemented'), opp('b', 2, 'proposed'), opp('c', 3, 'accepted')];
    const r = reconcileOpportunities(previous, [opp('c', 3)], T1, { rulesRun: new Set(['c']) });
    expect(r.opportunities.find((o) => o.id === 'a')).toMatchObject({ status: 'implemented' });
    expect(r.opportunities.find((o) => o.id === 'a')).not.toHaveProperty('resolution');
    expect(r.opportunities.find((o) => o.id === 'b')).toMatchObject({ status: 'proposed' });
    expect(r.outcomes).toEqual([]);
    // the same run with the rule running: it is verified
    expect(reconcileOpportunities(previous, [opp('c', 3)], T1, { rulesRun: new Set(['a', 'b', 'c']) }).outcomes.map((o) => o.kind).sort()).toEqual(['resolved_untracked', 'validated']);
  });

  it('every location suppressed in the repository closes it as suppressed, never as a fix', () => {
    const r = reconcileOpportunities([opp('a', 2, 'implemented')], [], T1, { suppressed: { after: { a: 2 } } });
    expect(r.opportunities[0]).toMatchObject({ status: 'archived', resolution: 'suppressed' });
    expect(r.opportunities[0]!.decision_reason).toMatch(/Not counted as a fix/);
    expect(r.outcomes).toEqual([{ opportunityId: 'a', ruleId: 'a', kind: 'suppressed', before: 2, after: 0, at: T1 }]);
    // the suppression is removed and the rule fires again: open again
    const back = reconcileOpportunities(r.opportunities, [opp('a', 2)], '2026-11-28T00:00:00.000Z');
    expect(back.opportunities[0]!.status).toBe('proposed');
  });

  it('locations suppressed since the last run are not progress; a real fix next to them is', () => {
    const suppressedOnly = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 3)], T1, { suppressed: { before: {}, after: { a: 2 } } });
    expect(suppressedOnly.outcomes).toEqual([]);
    const fixedToo = reconcileOpportunities([opp('a', 5, 'in_progress')], [opp('a', 2)], T1, { suppressed: { before: {}, after: { a: 2 } } });
    expect(fixedToo.outcomes[0]!.kind).toBe('progress');
    // a suppression that was already there does not hide progress
    const old = reconcileOpportunities([opp('a', 3, 'in_progress')], [opp('a', 2)], T1, { suppressed: { before: { a: 2 }, after: { a: 2 } } });
    expect(old.outcomes[0]!.kind).toBe('progress');
  });
});

describe('a person\'s rejection', () => {
  it('keeps its false-positive answer across analyses', () => {
    const r = reconcileOpportunities([{ ...opp('a', 2, 'rejected', 'fixture'), false_positive: true }], [opp('a', 2)], T1);
    expect(r.opportunities[0]).toMatchObject({ status: 'rejected', false_positive: true, decision_reason: 'fixture' });
  });
});

describe('calibration', () => {
  it('counts confirmations and false-positive rejections per rule', () => {
    const fb = ruleFeedback([opp('a', 1, 'validated'), opp('a', 1, 'implemented'), opp('b', 1, 'rejected', 'False positive: generated code'), opp('b', 1, 'rejected', 'not now')]);
    // an explicit answer wins over the reason's words
    const explicit = ruleFeedback([{ ...opp('c', 1, 'rejected', 'not a false positive, just not now'), false_positive: false }, { ...opp('c', 1, 'rejected', 'wrong'), false_positive: true }]);
    expect(explicit['c']).toEqual({ confirmed: 0, falsePositive: 1 });
    expect(fb).toEqual({ a: { confirmed: 2, falsePositive: 0 }, b: { confirmed: 0, falsePositive: 1 } });
  });

  it('moves precision towards observed outcomes, weighted against the prior', () => {
    expect(calibratedPrecision(0.6, undefined)).toBe(0.6);
    expect(calibratedPrecision(0.6, { confirmed: 0, falsePositive: 0 })).toBe(0.6);
    expect(calibratedPrecision(0.6, { confirmed: 10, falsePositive: 0 })).toBe(0.8);
    expect(calibratedPrecision(0.6, { confirmed: 0, falsePositive: 10 })).toBe(0.3);
  });
});
