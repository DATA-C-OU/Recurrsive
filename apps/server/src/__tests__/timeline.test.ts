import { describe, it, expect } from 'vitest';
import { fullCoverage } from '@recurrsive/engine';
import type { Outcome } from '@recurrsive/opportunities';
import { buildTimeline } from '../timeline.js';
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
      run('model', '2026-11-02T10:00:00.000Z', '2026-11-02T10:04:47.000Z', { findingCount: 3, explanations: { ...EXPLANATIONS, requested: true, duration_ms: 245_000 } }),
    ], [], () => undefined);
    expect(t.events.map((e) => e.description)).toEqual([
      '3 findings, 3 open opportunities, health 80; took 4 min 47 s, 4 min 5 s of it for the model\'s explanations.',
      '4 findings, 3 open opportunities, health 80; took 42 s.',
    ]);
    // Each snapshot keeps both times, whatever the events say once
    expect(t.snapshots.map((s) => [s.duration_ms, s.model_ms])).toEqual([[42_000, undefined], [287_000, 245_000]]);
  });

  it('says analyses that found the same once: how many, what each found and since when; every one stays in the snapshots', () => {
    const day = (d: number, hour: number, extra: Partial<SuccessfulRun> = {}) =>
      run(`r${d}-${hour}`, `2026-12-${d}T${String(hour).padStart(2, '0')}:00:00.000Z`, `2026-12-${d}T${String(hour).padStart(2, '0')}:00:05.000Z`, extra);
    const outcomes: Outcome[] = [{ opportunityId: 'o1', ruleId: 'security.x', kind: 'validated', before: 1, after: 0, at: '2026-12-21T09:00:03.000Z' }];
    const t = buildTimeline([
      day(20, 9, { findingCount: 5, healthScore: 78 }),
      day(21, 9), // verified a fix, and found what the three after it found
      day(22, 9), day(23, 9),
      failed('f', '2026-12-23T12:00:00.000Z', '2026-12-23T12:00:01.000Z', 'Could not clone'),
      day(24, 9), day(24, 10),
    ], outcomes, () => 'Insecure tokens');
    expect(t.events.map((e) => [e.type, e.title])).toEqual([
      ['analysis', '2 analyses, the same each time'],
      ['analysis_failed', 'Analysis failed'],
      ['analysis', '3 analyses, the same each time'],
      ['fix_verified', 'Fix verified: Insecure tokens'],
      ['analysis', 'Analysis completed'],
    ]);
    // The run is the newest of its analyses, and says when the first of them was
    expect(t.events[0]).toMatchObject({ id: 'r24-10', timestamp: '2026-12-24T10:00:05.000Z', description: '4 findings, 3 open opportunities, health 80.', metadata: { analyses: 2, since: '2026-12-24T09:00:05.000Z', finding_count: 4, opportunity_count: 3, health_score: 80, validated: 0 } });
    // The one that verified the fix began its run: what it verified reads after it
    expect(t.events[2]).toMatchObject({ id: 'r23-9', metadata: { analyses: 3, since: '2026-12-21T09:00:05.000Z', validated: 1 } });
    // An analysis alone is said as it always was
    expect(t.events[4]!.description).toBe('5 findings, 3 open opportunities, health 78; took 5 s.');
    expect(t.snapshots).toHaveLength(6);
  });

  it('attributes each outcome to the run that observed it and lists events newest first', () => {
    const outcomes: Outcome[] = [
      { opportunityId: 'o1', ruleId: 'security.x', kind: 'validated', before: 2, after: 0, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o2', ruleId: 'ai.y', kind: 'resolved_untracked', before: 1, after: 0, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o3', ruleId: 'ai.z', kind: 'new', before: 0, after: 1, at: '2026-11-02T10:00:03.000Z' },
      { opportunityId: 'o4', ruleId: 'ai.w', kind: 'regressed', before: 0, after: 1, at: '2026-11-03T00:00:00.000Z' }, // by a run that is no longer kept
    ];
    const t = buildTimeline([
      run('b', '2026-11-02T10:00:00.000Z', '2026-11-02T10:00:05.000Z', { healthScore: 90 }),
      run('a', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 70 }),
      failed('f', '2026-11-04T10:00:00.000Z', '2026-11-04T10:00:01.000Z', 'Could not clone'),
    ], outcomes, (id) => (id === 'o1' ? 'Insecure tokens' : undefined));
    expect(t.snapshots.map((s) => s.id)).toEqual(['a', 'b']);
    expect(t.snapshots[1]!.changes).toEqual({ validated: 1, progress: 0, grown: 0, regressed: 0, no_longer_detected: 1, recounted: 0 });
    expect(t.events.map((e) => e.type)).toEqual(['analysis_failed', 'regression', 'analysis', 'fix_verified', 'no_longer_detected', 'analysis']);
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

  it('gives each month: where its last analysis left the project, and what was verified in it by any analysis, kept or not', () => {
    const verified = (at: string, since: string | undefined, id: string): Outcome => ({ opportunityId: id, ruleId: 'security.x', kind: 'validated', before: 1, after: 0, at, ...(since ? { since } : {}) });
    const t = buildTimeline([
      run('sep', '2026-09-10T10:00:00.000Z', '2026-09-10T10:00:05.000Z', { healthScore: 60, opportunityCount: 9, engineVersion: '1.0.0' }),
      run('nov-1', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 70, opportunityCount: 6, engineVersion: '1.0.0' }),
      run('nov-2', '2026-11-30T23:59:50.000Z', '2026-11-30T23:59:55.000Z', { healthScore: 75, opportunityCount: 5, engineVersion: '1.1.0' }),
      failed('dec', '2026-12-02T10:00:00.000Z', '2026-12-02T10:00:01.000Z', 'Could not clone'),
    ], [
      verified('2026-08-20T00:00:00.000Z', undefined, 'before-any-kept-run'),
      verified('2026-11-05T00:00:00.000Z', '2026-11-04T00:00:00.000Z', 'quick'),
      verified('2026-11-06T00:00:00.000Z', '2026-11-01T12:00:00.000Z', 'slower'),
      { opportunityId: 'back', ruleId: 'ai.w', kind: 'regressed', before: 0, after: 1, at: '2026-12-01T00:00:00.000Z' },
      { opportunityId: 'n', ruleId: 'ai.w', kind: 'new', before: 0, after: 1, at: '2027-01-01T00:00:00.000Z' }, // no verification
    ], () => undefined);
    const none = { validated: 0, progress: 0, grown: 0, regressed: 0, no_longer_detected: 0, recounted: 0 };
    const quiet = { overall_health: null, opportunity_count: null, complete: null, same_scale: true, days_to_fix: null, engine_changed: false };
    expect(t.months).toEqual([
      { ...quiet, month: '2026-12', changes: { ...none, regressed: 1 } },
      { ...quiet, month: '2026-11', overall_health: 75, opportunity_count: 5, changes: { ...none, validated: 2 }, days_to_fix: 2.8, engine_changed: true },
      { ...quiet, month: '2026-10', changes: none },
      { ...quiet, month: '2026-09', overall_health: 60, opportunity_count: 9, changes: none },
      { ...quiet, month: '2026-08', changes: { ...none, validated: 1 } },
    ]);
    // A month in which another version of the engine took over from the month before
    const next = buildTimeline([
      run('a', '2026-12-10T10:00:00.000Z', '2026-12-10T10:00:05.000Z', { engineVersion: '1.0.0' }),
      run('b', '2027-01-10T10:00:00.000Z', '2027-01-10T10:00:05.000Z', { engineVersion: '1.1.0' }),
    ], [], () => undefined);
    expect(next.months.map((m) => [m.month, m.engine_changed])).toEqual([['2027-01', true], ['2026-12', false]]);
    expect(buildTimeline([], [], () => undefined).months).toEqual([]);
  });

  it('is deterministic for the same input', () => {
    const h = [run('a', '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:05.000Z', { healthScore: 70, dimensionCounts: {} })];
    expect(buildTimeline(h, [], () => undefined)).toEqual(buildTimeline(h, [], () => undefined));
  });
});
