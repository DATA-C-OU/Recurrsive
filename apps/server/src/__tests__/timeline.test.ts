import { describe, it, expect } from 'vitest';
import { fullCoverage } from '@recurrsive/engine';
import { buildTimeline, type StoredOutcome } from '../timeline.js';
import type { FailedRun, SuccessfulRun } from '../state.js';

const EXPLANATIONS = { requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 };
const run = (id: string, start: string, end: string, extra: Partial<SuccessfulRun> = {}): SuccessfulRun => ({
  id, startedAt: start, completedAt: end, durationMs: Date.parse(end) - Date.parse(start), findingCount: 4, opportunityCount: 3,
  healthScore: 80, dimensionCounts: {}, project: '/repo', explanations: EXPLANATIONS, suppressed: 0,
  includeReasoning: false, status: 'success', error: null, ...extra,
});
const failed = (id: string, start: string, end: string, error: string): FailedRun => ({
  id, startedAt: start, completedAt: end, durationMs: Date.parse(end) - Date.parse(start), findingCount: 0, opportunityCount: 0,
  includeReasoning: false, status: 'error', error,
});

describe('buildTimeline', () => {
  it("shows each run's recorded score and findings per dimension, and trends of both", () => {
    const t = buildTimeline([
      run('first', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 74, dimensionCounts: { security: 5 } }),
      run('second', '2026-11-02T10:00:00.000Z', '2026-11-02T10:00:05.000Z', { healthScore: 81, dimensionCounts: { security: 2 } }),
    ], [], () => undefined);
    expect(t.snapshots.map((s) => s.overall_health)).toEqual([74, 81]);
    expect(t.snapshots[1]!.maturity_scores.find((m) => m.dimension === 'security')).toEqual({ dimension: 'security', score: 82, findings: 2 });
    expect(t.trends.find((s) => s.dimension === 'overall_health')!.data_points).toEqual([
      { timestamp: '2026-11-01T10:00:05.000Z', value: 74, complete: null, same_scale: true },
      { timestamp: '2026-11-02T10:00:05.000Z', value: 81, complete: null, same_scale: true },
    ]);
    expect(t.trends.find((s) => s.dimension === 'security')!.data_points.map((p) => p.value)).toEqual([61, 82]);
  });

  it('says how long a run took, and how much of it the model did when it was asked', () => {
    const t = buildTimeline([
      run('engine', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:42.000Z'),
      run('model', '2026-11-02T10:00:00.000Z', '2026-11-02T10:04:47.000Z', { explanations: { ...EXPLANATIONS, requested: true, duration_ms: 245_000 } }),
    ], [], () => undefined);
    expect(t.events.map((e) => e.description)).toEqual([
      '4 findings, 3 open opportunities, health 80; took 4m 47s, 4m 5s of it for the model\'s explanations.',
      '4 findings, 3 open opportunities, health 80; took 42s.',
    ]);
  });

  it('attributes each outcome to the run that observed it and lists events newest first', () => {
    const outcomes: StoredOutcome[] = [
      { opportunityId: 'o1', ruleId: 'security.x', kind: 'validated', before: 2, after: 0, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o2', ruleId: 'ai.y', kind: 'resolved_untracked', before: 1, after: 0, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o3', ruleId: 'ai.z', kind: 'new', before: 0, after: 1, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o4', ruleId: 'ai.w', kind: 'regressed', before: 0, after: 1, at: '2026-11-03T00:00:00.000Z' }, // outside every run
    ];
    const t = buildTimeline([
      run('b', '2026-11-02T10:00:00.000Z', '2026-11-02T10:00:05.000Z', { healthScore: 90 }),
      run('a', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 70 }),
      failed('f', '2026-11-04T10:00:00.000Z', '2026-11-04T10:00:01.000Z', 'Could not clone'),
    ], outcomes, (id) => (id === 'o1' ? 'Insecure tokens' : undefined));
    expect(t.snapshots.map((s) => s.id)).toEqual(['a', 'b']);
    expect(t.snapshots[1]!.changes).toEqual({ validated: 1, progress: 0, regressed: 0, no_longer_detected: 1 });
    expect(t.events.map((e) => e.type)).toEqual(['analysis_failed', 'analysis', 'fix_verified', 'no_longer_detected', 'analysis']);
    expect(t.events.find((e) => e.type === 'fix_verified')!.title).toBe('Fix verified: Insecure tokens');
    expect(t.events.find((e) => e.type === 'no_longer_detected')!.title).toBe('No longer detected: ai.y');
    expect(t.events[0]!.description).toBe('Could not clone');
  });

  it('a run stored before coverage was recorded is scored as then and reports that it was not recorded', () => {
    const t = buildTimeline([run('old', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { dimensionCounts: { security: 1 } })], [], () => undefined);
    expect(t.snapshots[0]!.coverage).toMatchObject({ recorded: false, complete: null, rules: null });
    expect(t.snapshots[0]!.maturity_scores.every((m) => typeof m.score === 'number')).toBe(true);
  });

  it('scores each run over the size it counted, and marks the points scored before the size was counted', () => {
    const t = buildTimeline([
      run('before', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 0, dimensionCounts: { security: 30 }, coverage: fullCoverage() }),
      run('sized', '2026-11-02T10:00:00.000Z', '2026-11-02T10:00:05.000Z', { healthScore: 71, dimensionCounts: { security: 30 }, coverage: { ...fullCoverage(), productLines: 60_000 } }),
    ], [], () => undefined);
    // The same 30 findings over 60,000 lines (size 3) score as 10 do at the scale's size
    const security = (i: number) => t.snapshots[i]!.maturity_scores.find((m) => m.dimension === 'security')!.score;
    expect([security(0), security(1)]).toEqual([5, 37]);
    expect(t.snapshots.map((s) => s.coverage.product_lines)).toEqual([null, 60_000]);
    expect(t.snapshots.map((s) => s.same_scale)).toEqual([false, true]);
    for (const series of t.trends) {
      expect(series.data_points.map((p) => p.same_scale)).toEqual([false, true]);
    }
  });

  it('is deterministic for the same input', () => {
    const h = [run('a', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 70, dimensionCounts: {} })];
    expect(buildTimeline(h, [], () => undefined)).toEqual(buildTimeline(h, [], () => undefined));
  });
});
