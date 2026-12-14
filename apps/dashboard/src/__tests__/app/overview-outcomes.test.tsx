/**
 * The Overview answers "did what we did last time work?" and "which code is
 * this?" before anything else: the analyzed commit, the gate's verdict, and
 * each opportunity the latest analysis verified, found back, found fewer of,
 * or found gone without a decision, linked to where it is decided. Only fetch
 * (the network) is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import OverviewPage from '../../app/projects/[project]/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const run = (id: string, startedAt: string, commit?: string) => ({
  id, startedAt, completedAt: startedAt, durationMs: 1000, findingCount: 9, opportunityCount: 3, includeReasoning: false, status: 'success', error: null, ...(commit ? { commit } : {}),
});

function serve({ runs, outcomes }: { runs: unknown[]; outcomes: unknown[] }) {
  const fixed = makeOpportunity({ id: '11111111-1111-5111-8111-111111111111', title: 'Outbound calls without a timeout', status: 'validated' });
  const back = makeOpportunity({ id: '22222222-2222-5222-8222-222222222222', title: 'SQL built from request input', status: 'proposed' });
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    if (u.startsWith('/api/v1/analysis/history')) return Promise.resolve(jsonResponse({ data: runs, total: runs.length }));
    if (u.startsWith('/api/v1/outcomes')) return Promise.resolve(jsonResponse({ data: outcomes, total: outcomes.length }));
    if (u.startsWith('/api/v1/opportunities')) return Promise.resolve(jsonResponse({ data: [fixed, back], total: 2, limit: 200, offset: 0, has_more: false }));
    if (u.startsWith('/api/v1/analysis/brief')) return Promise.resolve(jsonResponse({ data: null }));
    if (u.startsWith('/api/v1/findings/summary')) return Promise.resolve(jsonResponse({ data: { total: 9, by_severity: { critical: 0, high: 2, medium: 4, low: 3 }, by_category: {}, by_analyzer: {} } }));
    if (u.startsWith('/api/v1/gate')) {
      return Promise.resolve(jsonResponse({ data: {
        verdict: 'pass', failing: [], warnings: [], reasons: [], notes: [], open: 1, in_force: { source: 'default' },
        summary: 'The gate passes.', rules_summary: 'Fails on an open opportunity at "high" or above (the default rules).', analyzed_at: '2026-12-12T09:00:05.000Z',
      } }));
    }
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: { phase: 'complete', progress: 100, message: '', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, running: null, queued: 0 } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

const outcome = (opportunityId: string, kind: string, at: string, counts: string) => ({ opportunityId, ruleId: 'rule.x', kind, before: 3, after: 0, counts, at });

describe('Overview: since the analysis before', () => {
  it('lists what the latest analysis measured, the news that needs attention first, each linked to where it is decided', async () => {
    serve({
      runs: [run('r2', '2026-12-12T09:00:00.000Z', 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0'), run('r1', '2026-12-11T09:00:00.000Z')],
      outcomes: [
        outcome('11111111-1111-5111-8111-111111111111', 'validated', '2026-12-12T09:00:05.000Z', '3 → 0 occurrences'),
        outcome('22222222-2222-5222-8222-222222222222', 'regressed', '2026-12-12T09:00:05.000Z', '0 → 2 occurrences'),
        outcome('33333333-3333-5333-8333-333333333333', 'resolved_untracked', '2026-12-12T09:00:05.000Z', '1 → 0 occurrences'),
        // measured by the analysis before: not news now
        outcome('11111111-1111-5111-8111-111111111111', 'progress', '2026-12-11T09:00:05.000Z', '5 → 3 occurrences'),
      ],
    });
    renderProjectPage(<OverviewPage />);
    const list = await screen.findByRole('list', { name: 'What changed since the analysis before' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Rule reported the issue again after validation · SQL built from request input0 → 2 occurrences',
      'Tracked issue no longer reported by rule · Outbound calls without a timeout3 → 0 occurrences',
      'No longer detected without a tracked decision · rule.x1 → 0 occurrences',
    ]);
    expect(within(items[1]!).getByRole('link')).toHaveAttribute('href', `/projects/${PROJECT.slug}/opportunities/11111111-1111-5111-8111-111111111111`);
    // disappearance without a tracked decision is not a validation; the page explains the distinction
    expect(screen.getByText('To record a rule-level validation, accept the opportunity before changing it. A later analysis can then compare the same rule; this still does not establish functional correctness.')).toBeInTheDocument();
    // and which code all this speaks for
    expect(screen.getByTestId('analysis-strip')).toHaveTextContent(/at a1b2c3d/);
    expect(screen.getByRole('link', { name: 'Gate passes' })).toHaveAttribute('href', '#gate');
  });

  it('says when nothing changed, and on a first analysis that there is nothing to compare yet', async () => {
    serve({ runs: [run('r2', '2026-12-12T09:00:00.000Z'), run('r1', '2026-12-11T09:00:00.000Z')], outcomes: [] });
    const { unmount } = renderProjectPage(<OverviewPage />);
    expect(await screen.findByText('No tracked issue stopped being reported or came back since the previous analysis.')).toBeInTheDocument();
    unmount();
    serve({ runs: [run('r1', '2026-12-11T09:00:00.000Z')], outcomes: [] });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText("This is the project's first analysis: a later run can show which tracked issues the same rules no longer report.")).toBeInTheDocument();
  });
});
