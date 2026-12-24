/**
 * A project's snapshots: one row per completed analysis, and a health score
 * from before the size of the code was counted says it is on an earlier
 * scale, so it is not read against the latest. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import SnapshotsView from '@/components/views/snapshots';
import { answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const coverage = (productLines: number | null) => ({
  recorded: true, complete: true, conclusive: true, rules: { run: 49, total: 49 }, failed: [], not_run: [], disabled_rules: [],
  evidence_skipped: [], evidence_partial: [], asked: [], not_assessed: [], product_lines: productLines, summary: 'All 49 rules ran.',
});
const snapshot = (id: string, timestamp: string, health: number, productLines: number | null, sameScale: boolean) => ({
  id, timestamp, duration_ms: 4000, overall_health: health, finding_count: 549, opportunity_count: 40,
  maturity_scores: [], coverage: coverage(productLines), same_scale: sameScale,
  changes: { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 },
});

describe('a project\'s snapshots', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      const listed = answerProjects(u);
      if (listed) return Promise.resolve(listed);
      if (u.startsWith('/api/v1/timeline/snapshots')) {
        return Promise.resolve(jsonResponse({
          data: [
            { ...snapshot('new', '2026-12-12T12:00:00.000Z', 52, 390_000, true), duration_ms: 62_000, model_ms: 22_000 },
            snapshot('old', '2026-12-11T12:00:00.000Z', 0, null, false),
          ],
          total: 2,
        }));
      }
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
  });

  it('marks the health of a run scored before the size of the code was counted', async () => {
    renderProjectPage(<SnapshotsView />, '/history');
    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).not.toHaveTextContent('earlier scale');
    expect(rows[1]).toHaveTextContent("0earlier scale, before the code's size was counted");
  });

  it('says how long each analysis took, and how much of it the model did where the run recorded it', async () => {
    renderProjectPage(<SnapshotsView />, '/history');
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Took' })).toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent("1m 2s22.0 s of it the model's explanations");
    expect(rows[1]).toHaveTextContent('4.0 s');
    expect(rows[1]).not.toHaveTextContent('of it the model');
  });
});
