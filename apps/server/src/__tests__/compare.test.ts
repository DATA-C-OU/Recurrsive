import { describe, expect, it } from 'vitest';
import { diffRuns } from '../routes/timeline.js';
import type { RunOpportunitySummary, SuccessfulRun } from '../state.js';

const baseRun = (id: string, over: Partial<SuccessfulRun> = {}): SuccessfulRun => ({
  id,
  startedAt: '2026-12-29T10:00:00.000Z',
  completedAt: '2026-12-29T10:01:00.000Z',
  durationMs: 60_000,
  findingCount: 10,
  opportunityCount: 2,
  healthScore: 70,
  dimensionCounts: { security: 2 },
  project: '/repo',
  suppressed: 0,
  explanations: { requested: false, written: 0, reused: 0, failed: 0, stale_dropped: 0 },
  includeReasoning: false,
  status: 'success',
  error: null,
  ...over,
});

const opp = (id: string, over: Partial<RunOpportunitySummary> = {}): RunOpportunitySummary => ({
  id,
  title: `Opportunity ${id}`,
  category: 'security',
  severity: 'high',
  occurrences: 4,
  files: 2,
  ...over,
});

describe('diffRuns', () => {
  it('returns resolved, introduced, and changed opportunities when both runs have snapshots', () => {
    const before = baseRun('r1', {
      commit: 'aaaa111',
      engineVersion: 'eng-1',
      opportunities: [
        opp('o-fixed', { title: 'Shell injection', severity: 'high', occurrences: 3, files: 1 }),
        opp('o-moved', { title: 'Known vulnerabilities', severity: 'critical', occurrences: 10, files: 4 }),
        opp('o-same', { title: 'Unpinned CI actions', severity: 'medium', occurrences: 5, files: 2 }),
      ],
    });
    const after = baseRun('r2', {
      commit: 'bbbb222',
      engineVersion: 'eng-1',
      opportunities: [
        opp('o-moved', { title: 'Known vulnerabilities', severity: 'high', occurrences: 4, files: 2 }),
        opp('o-same', { title: 'Unpinned CI actions', severity: 'medium', occurrences: 5, files: 2 }),
        opp('o-new', { title: 'Missing HTTP timeout', category: 'reliability', severity: 'medium', occurrences: 2, files: 1 }),
      ],
    });

    const diff = diffRuns(before, after);
    expect(diff).toEqual({
      code_changed: true,
      engine_changed: false,
      resolved: [before.opportunities![0]],
      introduced: [after.opportunities![2]],
      changed: [
        {
          id: 'o-moved',
          title: 'Known vulnerabilities',
          category: 'security',
          before: { severity: 'critical', occurrences: 10, files: 4 },
          after: { severity: 'high', occurrences: 4, files: 2 },
        },
      ],
    });
  });

  it('distinguishes an engine update on the same commit from a code change', () => {
    const before = baseRun('r1', { commit: 'same123', engineVersion: 'eng-1', opportunities: [opp('o-fp')] });
    const after = baseRun('r2', { commit: 'same123', engineVersion: 'eng-2', opportunities: [] });
    const diff = diffRuns(before, after);
    expect(diff).toMatchObject({
      code_changed: false,
      engine_changed: true,
      resolved: [before.opportunities![0]],
      introduced: [],
      changed: [],
    });
  });

  it('returns null when either run predates opportunity snapshots', () => {
    const legacy = baseRun('r1');
    const current = baseRun('r2', { opportunities: [opp('o-1')] });
    expect(diffRuns(legacy, current)).toBeNull();
    expect(diffRuns(current, legacy)).toBeNull();
  });
});
