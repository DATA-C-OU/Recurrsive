/**
 * What changed since an earlier analysis, whichever it is: added up from what
 * each one in between recorded, so it never says otherwise than the timeline.
 */

import { describe, expect, it } from 'vitest';
import type { Opportunity } from '#core';
import type { Outcome } from '#opportunities';
import { buildTimeline, changesSince } from '../timeline.js';

const outcome = (opportunityId: string, day: number, kind: Outcome['kind'], before: number, after: number, more: Partial<Outcome> = {}): Outcome => ({ opportunityId, ruleId: `rule.${opportunityId}`, kind, before, after, at: `2026-12-${day}T10:00:03.000Z`, ...more });
const opportunity = (id: string, day: number, more: object = {}): Opportunity => ({ id, title: `About ${id}`, status: 'proposed', created_at: `2026-12-${String(day).padStart(2, '0')}T10:00:02.000Z`, locations: [{ file: 'a.ts' }, { file: 'b.ts' }], tags: [`rule.${id}`], ...more }) as Opportunity;
const since = (day: number, outcomes: Outcome[], opportunities: Opportunity[] = [], full = false) =>
  changesSince({ completedAt: `2026-12-${day}T10:00:05.000Z` }, { outcomes, full }, opportunities);

describe('what changed since an earlier analysis', () => {
  it('is one line for each opportunity, what a person looks for first before the rest', () => {
    const outcomes = [
      outcome('before', 10, 'validated', 9, 0), // seen by the earlier analysis itself
      outcome('counted', 11, 'recounted', 7, 4, { cause: 'rule_changed' }),
      outcome('fixed', 11, 'progress', 5, 2), outcome('fixed', 12, 'validated', 2, 0, { since: '2026-12-01T00:00:00.000Z' }),
      outcome('back', 12, 'validated', 3, 0), outcome('back', 13, 'regressed', 0, 1),
    ];
    const opportunities = [opportunity('fixed', 1, { status: 'validated' }), opportunity('back', 1), opportunity('counted', 1), opportunity('later', 12)];
    expect(since(10, outcomes, opportunities)!.map((c) => `${c.type} | ${c.title} | ${c.description}`)).toEqual([
      'fix_verified | Fix verified: About fixed | 5 → 0 occurrences.',
      'regression | Regression: About back | 3 → 1 occurrence.',
      'new | New: About later | 2 occurrences.',
      'recounted | Counted differently: About counted | 7 → 4 occurrences: the rule that finds it has changed since the analysis before.',
    ]);
    // Against a later one, only what came after it
    expect(since(12, outcomes, opportunities)!.map((c) => c.type)).toEqual(['regression']);
  });

  it('leaves out what came and went in between, and what is as it was', () => {
    const outcomes = [outcome('came', 12, 'resolved_untracked', 2, 0), outcome('same', 11, 'grown', 2, 5), outcome('same', 12, 'progress', 5, 2)];
    expect(since(10, outcomes, [opportunity('came', 11, { status: 'archived' }), opportunity('same', 1)])).toEqual([]);
  });

  it('says it in the words of the timeline: one step is the same line on both', () => {
    const outcomes = [outcome('fixed', 11, 'validated', 11, 0, { suppressed: 1 })];
    const [said] = since(10, outcomes, [opportunity('fixed', 1)])!;
    const [event] = buildTimeline([], outcomes, () => 'About fixed').events;
    expect([said!.type, said!.title, said!.description]).toEqual([event!.type, event!.title, event!.description]);
  });

  it('is not said where the record no longer goes back that far', () => {
    const outcomes = [outcome('a', 12, 'validated', 1, 0)];
    expect(since(10, outcomes, [], true)).toBeNull();
    expect(since(13, outcomes, [], true)).toEqual([]);
    expect(since(10, outcomes, [], false)).toHaveLength(1);
  });
});
