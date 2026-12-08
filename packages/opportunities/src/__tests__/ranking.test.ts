/**
 * Tests for scoring and ranking utilities.
 */

import { describe, it, expect } from 'vitest';
import type { Opportunity } from '@recurrsive/core';
import { computeScore, rankOpportunities, groupByDependency, priority, priorityBreakdown, priorityFormula, rankingOf, severityTotal } from '../ranking.js';

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Create a minimal valid Opportunity for scoring tests. */
function makeOpp(overrides: Partial<{
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  confidence: number;
  t_shirt: 'xs' | 's' | 'm' | 'l' | 'xl';
  risk_level: 'critical' | 'high' | 'medium' | 'low' | 'negligible';
  evidence_count: number;
  metric_count: number;
  estimated_hours?: number;
  occurrences: number;
  status: 'proposed' | 'rejected' | 'archived' | 'validated';
  dependencies: string[];
  related: string[];
}> = {}): Opportunity {
  const {
    id = '00000000-0000-0000-0000-000000000001',
    severity = 'medium',
    confidence = 0.8,
    t_shirt = 'm',
    risk_level = 'medium',
    evidence_count = 2,
    metric_count = 1,
    estimated_hours,
    occurrences = 1,
    status = 'proposed',
    dependencies = [],
    related = [],
  } = overrides;

  // Build evidence array of the given count
  const evidence = Array.from({ length: evidence_count }, (_, i) => ({
    id: `e${i}-0000-0000-0000-000000000000`,
    type: 'code' as const,
    source: 'test',
    description: `Evidence item ${i}`,
    entity_ids: [],
    collected_at: '2026-01-01T00:00:00.000Z',
    confidence: 0.9,
  }));

  // Build metrics array
  const metrics = Array.from({ length: metric_count }, (_, i) => ({
    name: `metric_${i}`,
    current_value: i,
    expected_value: i + 1,
    change_percent: 10,
    direction: 'increase' as const,
  }));

  return {
    id,
    title: 'Test Opportunity',
    type: 'opportunity',
    category: 'performance',
    severity,
    problem: 'Test problem',
    evidence,
    recommendation: 'Fix it',
    expected_impact: {
      summary: 'Some impact',
      metrics,
      affected_services: ['svc-a'],
    },
    confidence,
    effort: {
      t_shirt,
      estimated_hours,
      skills_required: [],
      dependencies,
    },
    risk: {
      level: risk_level,
      description: 'Some risk',
      mitigations: [],
    },
    validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] },
    reasoning: {
      proposer: 'agent-1',
    },
    locations: Array.from({ length: occurrences }, (_, i) => ({ file: `src/f${i}.ts`, start_line: 1 })),
    related,
    status,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  } as unknown as Opportunity;
}

// ---------------------------------------------------------------------------
// computeScore tests
// ---------------------------------------------------------------------------

describe('computeScore', () => {
  it('matches the documented formula', () => {
    // medium (3) × 0.8 ÷ 8 hours = 0.3; score = 1 − e^(−0.3/10)
    const opp = makeOpp({ severity: 'medium', confidence: 0.8, estimated_hours: 8, occurrences: 1 });
    expect(computeScore(opp)).toBeCloseTo(1 - Math.exp(-(3 * 0.8) / 8 / 10), 3);
  });

  it('ranks higher severity above lower, all else equal', () => {
    const a = computeScore(makeOpp({ severity: 'critical', estimated_hours: 4 }));
    const b = computeScore(makeOpp({ severity: 'high', estimated_hours: 4 }));
    const c = computeScore(makeOpp({ severity: 'low', estimated_hours: 4 }));
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it('lower effort produces a higher score, all else equal', () => {
    expect(computeScore(makeOpp({ estimated_hours: 1 }))).toBeGreaterThan(computeScore(makeOpp({ estimated_hours: 16 })));
  });

  it('counts the risk of every location: more locations for the same work rank higher', () => {
    const one = computeScore(makeOpp({ occurrences: 1, estimated_hours: 4 }));
    const eight = computeScore(makeOpp({ occurrences: 8, estimated_hours: 4 }));
    expect(eight).toBeGreaterThan(one);
  });

  it('does not rank a problem lower for being spread: the risk removed per hour stays the same', () => {
    // As a rule's effort grows with its locations (base + per location), 93 complex functions rank no lower than 3
    const spread = (n: number) => priority(makeOpp({ severity: 'high', confidence: 0.9, occurrences: n, estimated_hours: 1 + 2 * n }));
    expect(spread(93)).toBeGreaterThanOrEqual(spread(3));
    expect(spread(3)).toBeGreaterThan(spread(1));
  });

  it('counts the severity its findings carry, as built, not the worst severity once per location', () => {
    const worst = makeOpp({ severity: 'high', occurrences: 3, estimated_hours: 3 });
    expect(severityTotal(worst)).toBe(30); // built without it: once per location
    const mixed: Opportunity = { ...worst, severity_total: 12 }; // one high finding and two low ones
    expect(severityTotal(mixed)).toBe(12);
    expect(priority(mixed)).toBeLessThan(priority(worst));
  });

  it('confidence scales the score', () => {
    expect(computeScore(makeOpp({ confidence: 0.9 }))).toBeGreaterThan(computeScore(makeOpp({ confidence: 0.3 })));
  });

  it('closed opportunities (validated, rejected, archived) score 0: they need no more work', () => {
    expect(computeScore(makeOpp({ status: 'rejected' }))).toBe(0);
    expect(computeScore(makeOpp({ status: 'archived' }))).toBe(0);
    expect(computeScore(makeOpp({ status: 'validated' }))).toBe(0);
  });

  describe('edge cases', () => {
    it('stays within [0, 1) for extreme inputs', () => {
      const s = computeScore(makeOpp({ severity: 'critical', confidence: 1, estimated_hours: 0, occurrences: 10_000 }));
      expect(s).toBeGreaterThan(0.99);
      expect(s).toBeLessThanOrEqual(1);
      expect(computeScore(makeOpp({ severity: 'info', confidence: 0 }))).toBe(0);
    });

    it('falls back to estimated_days when hours are missing', () => {
      expect(computeScore(makeOpp({ estimated_hours: undefined }))).toBeGreaterThan(0);
    });
  });
});

describe('rankOpportunities', () => {
  it('returns a new array sorted by composite score descending', () => {
    const low = makeOpp({ id: '00000000-0000-0000-0000-000000000001', severity: 'low', confidence: 0.3 });
    const high = makeOpp({ id: '00000000-0000-0000-0000-000000000002', severity: 'critical', confidence: 0.9 });
    const mid = makeOpp({ id: '00000000-0000-0000-0000-000000000003', severity: 'medium', confidence: 0.6 });

    const ranked = rankOpportunities([low, mid, high]);

    expect(ranked[0]!.id).toBe(high.id);
    expect(ranked[ranked.length - 1]!.id).toBe(low.id);
  });

  it('does not mutate the original array', () => {
    const opps = [
      makeOpp({ id: '00000000-0000-0000-0000-000000000001', severity: 'low' }),
      makeOpp({ id: '00000000-0000-0000-0000-000000000002', severity: 'critical' }),
    ];
    const originalIds = opps.map((o) => o.id);
    rankOpportunities(opps);
    expect(opps.map((o) => o.id)).toEqual(originalIds);
  });

  it('returns empty array for empty input', () => {
    expect(rankOpportunities([])).toEqual([]);
  });

  it('preserves all elements', () => {
    const opps = [
      makeOpp({ id: '00000000-0000-0000-0000-000000000001' }),
      makeOpp({ id: '00000000-0000-0000-0000-000000000002' }),
      makeOpp({ id: '00000000-0000-0000-0000-000000000003' }),
    ];
    const ranked = rankOpportunities(opps);
    expect(ranked).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// groupByDependency tests
// ---------------------------------------------------------------------------

describe('groupByDependency', () => {
  it('places standalone opportunities in separate groups', () => {
    const a = makeOpp({ id: '00000000-0000-0000-0000-000000000001' });
    const b = makeOpp({ id: '00000000-0000-0000-0000-000000000002' });

    const groups = groupByDependency([a, b]);

    expect(groups).toHaveLength(2);
    expect(groups[0]!.memberIds).toHaveLength(1);
    expect(groups[1]!.memberIds).toHaveLength(1);
  });

  it('clusters opportunities connected by dependencies', () => {
    const a = makeOpp({
      id: '00000000-0000-0000-0000-000000000001',
      dependencies: ['00000000-0000-0000-0000-000000000002'],
    });
    const b = makeOpp({ id: '00000000-0000-0000-0000-000000000002' });

    const groups = groupByDependency([a, b]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.memberIds).toHaveLength(2);
    expect(groups[0]!.memberIds).toContain(a.id);
    expect(groups[0]!.memberIds).toContain(b.id);
  });

  it('clusters opportunities connected by related field', () => {
    const a = makeOpp({
      id: '00000000-0000-0000-0000-000000000001',
      related: ['00000000-0000-0000-0000-000000000002'],
    });
    const b = makeOpp({ id: '00000000-0000-0000-0000-000000000002' });

    const groups = groupByDependency([a, b]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.memberIds).toHaveLength(2);
  });

  it('handles transitive dependencies (A→B, B→C becomes one group)', () => {
    const a = makeOpp({
      id: '00000000-0000-0000-0000-000000000001',
      dependencies: ['00000000-0000-0000-0000-000000000002'],
    });
    const b = makeOpp({
      id: '00000000-0000-0000-0000-000000000002',
      dependencies: ['00000000-0000-0000-0000-000000000003'],
    });
    const c = makeOpp({ id: '00000000-0000-0000-0000-000000000003' });

    const groups = groupByDependency([a, b, c]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.memberIds).toHaveLength(3);
  });

  it('ignores dependencies pointing to IDs not in the input set', () => {
    const a = makeOpp({
      id: '00000000-0000-0000-0000-000000000001',
      dependencies: ['00000000-0000-0000-0000-999999999999'], // not in input
    });
    const b = makeOpp({ id: '00000000-0000-0000-0000-000000000002' });

    const groups = groupByDependency([a, b]);

    expect(groups).toHaveLength(2);
  });

  it('returns empty array for empty input', () => {
    expect(groupByDependency([])).toEqual([]);
  });

  it('members array contains the actual Opportunity objects', () => {
    const a = makeOpp({ id: '00000000-0000-0000-0000-000000000001' });
    const groups = groupByDependency([a]);

    expect(groups[0]!.members[0]).toBe(a);
  });

  it('rootId is one of the memberIds', () => {
    const a = makeOpp({
      id: '00000000-0000-0000-0000-000000000001',
      dependencies: ['00000000-0000-0000-0000-000000000002'],
    });
    const b = makeOpp({ id: '00000000-0000-0000-0000-000000000002' });

    const groups = groupByDependency([a, b]);

    expect(groups[0]!.memberIds).toContain(groups[0]!.rootId);
  });
});

describe('priorityBreakdown and rankingOf', () => {
  it('states the inputs priority used and its result', () => {
    const o = makeOpp({ severity: 'high', confidence: 0.9, occurrences: 4, estimated_hours: 16 });
    // 4 high locations (40) × 0.9 ÷ 16 hours = 2.25
    expect(priorityBreakdown(o)).toEqual({ severity_total: 40, confidence: 0.9, occurrences: 4, effort_hours: 16, priority: 2.25, score: computeScore(o) });
    expect(priorityFormula(priorityBreakdown(o))).toBe('severity 40 (4 locations) × confidence 90% ÷ 16 hours of effort = 2.25');
  });

  it('serves the priority as one sentence with its own numbers: what every surface shows', () => {
    const o = makeOpp({ id: 'q', severity: 'medium', confidence: 0.9, occurrences: 10, estimated_hours: 3 });
    expect(rankingOf([o]).get('q')).toMatchObject({ rank: 1, of: 1, formula: 'severity 30 (10 locations) × confidence 90% ÷ 3 hours of effort = 9.00' });
  });

  it('floors effort at one hour, as priority does', () => {
    expect(priorityBreakdown(makeOpp({ estimated_hours: 0.25 })).effort_hours).toBe(1);
  });

  it('ranks the open ones 1..n in rank order and gives closed ones no rank', () => {
    const top = makeOpp({ id: '00000000-0000-0000-0000-00000000000a', severity: 'critical' });
    const next = makeOpp({ id: '00000000-0000-0000-0000-00000000000b', severity: 'low' });
    const done = makeOpp({ id: '00000000-0000-0000-0000-00000000000c', severity: 'critical', status: 'rejected' });
    const r = rankingOf([next, done, top]);
    expect(r.get(top.id)).toMatchObject({ rank: 1, of: 2 });
    expect(r.get(next.id)).toMatchObject({ rank: 2, of: 2 });
    expect(r.get(done.id)).toMatchObject({ rank: null, of: 2, priority: 0 });
  });
});
