import { describe, expect, it } from 'vitest';
import { coverageReport, fullCoverage, HEALTH_DIMENSIONS } from '@recurrsive/engine';
import { compareRuns } from '../tools/timeline.js';
import type { TimelineSnapshot } from '../server-types.js';

/** A run as the server's timeline records it, with the product lines its analysis counted (none: before they were counted). */
function run(id: string, overall: number, productLines?: number): TimelineSnapshot {
  return {
    id,
    timestamp: `2026-12-0${id}T10:00:00.000Z`,
    duration_ms: 1000,
    overall_health: overall,
    finding_count: 40,
    opportunity_count: 12,
    maturity_scores: HEALTH_DIMENSIONS.map((dimension) => ({ dimension, score: overall, findings: 4 })),
    coverage: coverageReport(productLines === undefined ? fullCoverage() : { ...fullCoverage(), productLines }),
    // In these timelines the latest run counted its size: one that did not is on an earlier scale
    same_scale: productLines !== undefined,
    changes: { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 },
  };
}

describe('comparing two runs of the timeline', () => {
  it('states the change in health between two runs on one scale', () => {
    const result = compareRuns({ snapshots: [run('1', 40, 90_000), run('2', 55, 95_000)], events: [] }, 1, 2);
    expect(result.change.overall_health).toBe(15);
    expect(result.dimensions.every((d) => d.score_change === 15)).toBe(true);
  });

  it('states none between a run scored before the size of the code was counted and one divided over its size', () => {
    const result = compareRuns({ snapshots: [run('1', 0), run('2', 71, 390_000)], events: [] }, 1, 2);
    expect(result.change.overall_health).toBeNull();
    expect(result.dimensions.every((d) => d.score_change === null)).toBe(true);
    // The counts are not on a scale: their change is still stated
    expect(result.change.finding_count).toBe(0);
    expect(result.note).toContain('different scales');
    expect([result.baseline.health_on_latest_scale, result.target.health_on_latest_scale]).toEqual([false, true]);
  });

  it('counts what was verified after the baseline up to the target, by runs that are kept and runs that are not', () => {
    const event = (type: string, timestamp: string) => ({ id: `${timestamp}:${type}`, type, timestamp, title: '', description: '', metadata: {} });
    const events = [
      event('fix_verified', '2026-12-05T10:00:00.000Z'), // after the target
      event('analysis', '2026-12-03T10:00:00.000Z'),
      event('no_longer_detected', '2026-12-03T10:00:00.000Z'),
      event('regression', '2026-12-02T12:00:00.000Z'), // by a run no longer kept
      event('grew', '2026-12-02T12:00:00.000Z'),
      event('recounted', '2026-12-03T10:00:00.000Z'),
      event('grew', '2026-12-01T10:00:00.000Z'), // the baseline's own
      event('fix_verified', '2026-12-02T12:00:00.000Z'),
      event('progress', '2026-12-01T10:00:00.000Z'), // the baseline's own
    ];
    const result = compareRuns({ snapshots: [run('1', 40, 90_000), run('3', 55, 95_000), run('5', 60, 95_000)], events }, 1, 2);
    expect(result.outcomes_recorded_after_baseline).toEqual({ validated: 1, progress: 0, grown: 1, regressed: 1, no_longer_detected: 1, recounted: 1 });
  });
});
