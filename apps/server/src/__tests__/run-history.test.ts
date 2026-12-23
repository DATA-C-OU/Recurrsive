/** What is kept of a project's past (run-history.ts): its runs thinned with age, and a ledger of what was verified that is its own. */

import { afterEach, describe, expect, it } from 'vitest';
import type { Outcome } from '@recurrsive/opportunities';
import { addToLedger, keptRuns, ledgerPerProject, MAX_OUTCOMES, outcomesOf, RECENT_RUNS, WEEKS_KEPT } from '../run-history.js';
import type { AnalysisHistoryEntry } from '../state.js';
import { store } from '../store.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONDAY = Date.parse('2026-01-05T00:00:00.000Z');

const run = (at: number, status: 'success' | 'error' = 'success'): AnalysisHistoryEntry => {
  const base = { id: new Date(at).toISOString(), startedAt: new Date(at - 1000).toISOString(), completedAt: new Date(at).toISOString(), durationMs: 1000, includeReasoning: false };
  return status === 'error'
    ? { ...base, status, error: 'stopped', findingCount: 0, opportunityCount: 0 }
    : { ...base, status, error: null, findingCount: 1, opportunityCount: 1, healthScore: 80, dimensionCounts: {}, project: '/repo', suppressed: 0, explanations: { requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 } };
};
const idsOf = (runs: readonly AnalysisHistoryEntry[]): string[] => runs.map((r) => r.id);

describe('the runs that are kept', () => {
  it('are all of them while they are few', () => {
    const few = Array.from({ length: RECENT_RUNS }, (_, i) => run(MONDAY + i * HOUR, i % 2 ? 'error' : 'success'));
    expect(keptRuns(few)).toEqual(few);
  });

  it('are the newest as they are, and before those the last that completed of each week', () => {
    // Four weeks of a run every six hours, the last run of every week one that failed
    const all = Array.from({ length: 4 * 7 * 4 }, (_, i) => run(MONDAY + i * 6 * HOUR, i % 28 === 27 ? 'error' : 'success'));
    const kept = keptRuns(all);
    expect(kept.slice(-RECENT_RUNS)).toEqual(all.slice(-RECENT_RUNS));
    expect(idsOf(kept.slice(0, -RECENT_RUNS))).toEqual(['2026-01-07T18:00:00.000Z']);

    const longer = [...all, ...Array.from({ length: RECENT_RUNS }, (_, i) => run(MONDAY + 28 * DAY + i * HOUR))];
    expect(idsOf(keptRuns(longer).slice(0, -RECENT_RUNS))).toEqual(['2026-01-11T12:00:00.000Z', '2026-01-18T12:00:00.000Z', '2026-01-25T12:00:00.000Z', '2026-02-01T12:00:00.000Z']);
  });

  it('are the same thinned after every run or once at the end', () => {
    const all = Array.from({ length: 700 }, (_, i) => run(MONDAY + i * 5 * HOUR, i % 11 === 0 ? 'error' : 'success'));
    let kept: AnalysisHistoryEntry[] = [];
    for (const r of all) kept = keptRuns([...kept, r]);
    expect(kept).toEqual(keptRuns(all));
    expect(keptRuns(kept)).toEqual(kept);
    expect(kept.length).toBeLessThan(RECENT_RUNS + 25);
  });

  it('reach back ten years, and no further', () => {
    const weekly = Array.from({ length: WEEKS_KEPT + RECENT_RUNS + 40 }, (_, i) => run(MONDAY + i * 7 * DAY));
    expect(idsOf(keptRuns(weekly))).toEqual(idsOf(weekly.slice(40)));
  });
});

describe('the ledger of what was verified', () => {
  const outcome = (id: string, at: string, kind: Outcome['kind'] = 'validated'): Outcome => ({ opportunityId: id, ruleId: 'security.x', kind, before: 1, after: 0, at });

  afterEach(async () => { await store.clear('outcomes'); });

  it('is each project\'s own: one that makes many pushes out none of another\'s', async () => {
    await addToLedger('/quiet', [outcome('kept', '2026-01-01T00:00:00.000Z')]);
    await addToLedger('/noisy', Array.from({ length: MAX_OUTCOMES }, (_, i) => outcome(`n${i}`, '2026-02-01T00:00:00.000Z')));
    await addToLedger('/noisy', [outcome('last', '2026-03-01T00:00:00.000Z')]);
    await addToLedger('/noisy', []);
    expect((await outcomesOf('/quiet')).map((o) => o.opportunityId)).toEqual(['kept']);
    const noisy = await outcomesOf('/noisy');
    expect([noisy.length, noisy[0]!.opportunityId, noisy.at(-1)!.opportunityId]).toEqual([MAX_OUTCOMES, 'n1', 'last']);
    expect(await outcomesOf('/unknown')).toEqual([]);
  });

  it('takes over what was kept in one table for every project, in order, once', async () => {
    await store.append('outcomes', { ...outcome('a2', '2026-01-02T00:00:00.000Z'), project: '/a' });
    await store.append('outcomes', { ...outcome('b1', '2026-01-01T00:00:00.000Z'), project: '/b' });
    await store.append('outcomes', { ...outcome('a1', '2026-01-01T00:00:00.000Z'), project: '/a' });
    // Stopped halfway before: `/a` has one of its own already, its row not yet removed; and a run has added one since
    await addToLedger('/a', [outcome('a1', '2026-01-01T00:00:00.000Z'), outcome('a3', '2026-01-03T00:00:00.000Z')]);
    expect(await ledgerPerProject()).toBe(3);
    expect(await outcomesOf('/a')).toEqual([outcome('a1', '2026-01-01T00:00:00.000Z'), outcome('a2', '2026-01-02T00:00:00.000Z'), outcome('a3', '2026-01-03T00:00:00.000Z')]);
    expect((await outcomesOf('/b')).map((o) => o.opportunityId)).toEqual(['b1']);
    expect((await store.entries('outcomes')).map(([key]) => key).sort()).toEqual(['/a', '/b']);
    expect(await ledgerPerProject()).toBe(0);
  });
});
