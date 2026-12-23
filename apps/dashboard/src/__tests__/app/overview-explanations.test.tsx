/**
 * The Overview says what the explanation step of the latest analysis did, and
 * why it failed when it did. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import OverviewPage from '../../app/projects/[project]/page';
import { answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

function withRun(explanations: Record<string, unknown> | undefined, brief: unknown = null) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    // The gate is its own read: these tests are about another part of the page, and their server has no verdict to give
    if (u.startsWith('/api/v1/gate')) return Promise.resolve(jsonResponse({ error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet.' }, 404));
    if (u.startsWith('/api/v1/analysis/brief')) return Promise.resolve(jsonResponse({ data: brief }));
    if (u.startsWith('/api/v1/analysis/history')) {
      return Promise.resolve(jsonResponse({ data: [{ id: 'r1', startedAt: '2026-11-28T07:00:00.000Z', completedAt: '2026-11-28T07:00:30.000Z', durationMs: 30000, findingCount: 20, opportunityCount: 12, includeReasoning: true, status: 'success', error: null, ...(explanations ? { explanations } : {}) }], total: 1 }));
    }
    if (u.startsWith('/api/v1/findings/summary')) return Promise.resolve(jsonResponse({ data: { total: 20, by_severity: { critical: 0, high: 4, medium: 10, low: 6 }, by_category: {}, by_analyzer: {} } }));
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: { phase: 'complete', progress: 100, message: '', startedAt: null, completedAt: null, error: null, project_id: 'p1', running: null, queued: 0 } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

describe('Overview: the explanation step of the latest analysis', () => {
  beforeEach(() => localStorage.clear());

  it('says how many open opportunities were explained, written or unchanged, and what the model read and wrote', async () => {
    withRun({ requested: true, considered: 12, explained: 4, reused: 8, failed: 0, stale_dropped: 4, model: 'claude-opus-5-5', usage: { input_tokens: 52310, output_tokens: 4120 } });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText(/Explanations: 12 of 12 open opportunities explained \(4 written by claude-opus-5-5, 8 unchanged since they were written\)\. The model read 52,310 tokens and wrote 4,120\./)).toBeInTheDocument();
  });

  it('says how the debated verdicts stand, how many this analysis debated and how many it kept', async () => {
    withRun({
      requested: true, considered: 16, explained: 16, reused: 0, failed: 0, stale_dropped: 0, model: 'claude-opus-5-5',
      debate: { debated: 4, reused: 7, upheld: 4, changed: 7, disputed: 0, unresolved: 0, stale_dropped: 0 },
    });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('debate-line')).toHaveTextContent('Debate: 11 verdicts checked against more of the code: 4 upheld, 7 changed, 0 disputed (4 in this analysis; 7 kept from an earlier one, the code they read unchanged).');
  });

  it('says how much of the analysis the model took, and only the whole when it was not asked', async () => {
    withRun({ requested: true, considered: 12, explained: 12, reused: 0, failed: 0, stale_dropped: 0, duration_ms: 22000 });
    const { unmount } = renderProjectPage(<OverviewPage />);
    expect(await screen.findByText(/^Took/)).toHaveTextContent("Took 30.0 s, 22.0 s of it for the model's explanations.");
    unmount();
    withRun({ requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText(/^Took/)).toHaveTextContent(/^Took 30\.0 s\.$/);
  });

  it('each count of findings leads to them, filtered; a count of none leads nowhere', async () => {
    withRun({ requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 });
    renderProjectPage(<OverviewPage />);
    const medium = await screen.findByRole('link', { name: /^Medium\s*10$/ });
    expect(medium).toHaveAttribute('href', '/projects/werhythm-production/findings?severity=medium');
    expect(screen.getByRole('link', { name: /^Findings\s*20$/ })).toHaveAttribute('href', '/projects/werhythm-production/findings');
    expect(screen.queryByRole('link', { name: /^Critical/ })).not.toBeInTheDocument();
  });

  it('an unchanged analysis still says how its debated verdicts stand', async () => {
    withRun({
      requested: true, considered: 16, explained: 0, reused: 16, failed: 0, stale_dropped: 0,
      debate: { debated: 0, reused: 6, upheld: 4, changed: 2, disputed: 0, unresolved: 0, stale_dropped: 0 },
    });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('debate-line')).toHaveTextContent('Debate: 6 verdicts checked against more of the code: 4 upheld, 2 changed, 0 disputed (6 kept from an earlier one, the code they read unchanged).');
  });

  it('a failure says why and points to Settings', async () => {
    withRun({ requested: true, considered: 10, explained: 0, reused: 0, failed: 10, stale_dropped: 0, error: 'The Anthropic API key was refused' });
    renderProjectPage(<OverviewPage />);
    const line = await screen.findByText(/Explanations: 0 of 10 open opportunities explained \(10 failed\)\. First failure: The Anthropic API key was refused\./);
    expect(line).toHaveAttribute('role', 'status');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  });

  it('a missing key says the step did not run', async () => {
    withRun({ requested: true, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0, error: 'RECURRSIVE_LLM_API_KEY is not set' });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText(/Explanations were not written: RECURRSIVE_LLM_API_KEY is not set\./)).toBeInTheDocument();
  });

  it('says nothing when explanations were not asked for, or for runs recorded before this was stored', async () => {
    withRun({ requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 2 });
    const { unmount } = renderProjectPage(<OverviewPage />);
    await screen.findByTestId('analysis-strip');
    expect(screen.queryByText(/Explanations:/)).toBeNull();
    unmount();
    withRun(undefined);
    renderProjectPage(<OverviewPage />);
    await screen.findByTestId('analysis-strip');
    expect(screen.queryByText(/Explanations:/)).toBeNull();
  });

  it('shows the brief: where to start, what looks like noise and what drives the health index, linked and labeled', async () => {
    const brief = {
      summary: 'Health 90, up from 88; one high-severity risk is left open.',
      start_with: [{ opportunity_id: 'o1', why: 'High severity, three queries, a small fix.', title: 'SQL built from request input', status: 'proposed', rank: 1 }],
      likely_noise: [{ opportunity_id: 'o2', why: 'Both locations are generated files.', title: 'Oversized source files', status: 'rejected', rank: null }],
      health: 'The SQL findings carry 15 of 19.5 points.',
      model: 'claude-opus-5-5', generated_at: '2026-12-07T21:00:00.000Z',
    };
    withRun({ requested: true, considered: 2, explained: 2, reused: 0, failed: 0, stale_dropped: 0, model: 'claude-opus-5-5', brief: { status: 'written' } }, brief);
    renderProjectPage(<OverviewPage />);
    // the model's reading is there, folded under the ranking it does not change, and labeled for what it is
    expect(await screen.findByText("The model's reading of this analysis")).toBeInTheDocument();
    expect(screen.getByTestId('brief-label')).toHaveTextContent('Written by a language model (claude-opus-5-5)');
    expect(screen.getByTestId('brief-label')).toHaveTextContent('It changes no number or rank');
    expect(screen.getByText('Health 90, up from 88; one high-severity risk is left open.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SQL built from request input' })).toHaveAttribute('href', '/projects/werhythm-production/opportunities/o1');
    expect(screen.getByTestId('brief-start')).toHaveTextContent('#1 in the ranking');
    expect(screen.getByTestId('brief-noise')).toHaveTextContent('decided since: Rejected');
    expect(screen.getByText('The SQL findings carry 15 of 19.5 points.')).toBeInTheDocument();
  });

  it('a brief that failed says why; no brief and no failure shows nothing', async () => {
    withRun({ requested: true, considered: 2, explained: 2, reused: 0, failed: 0, stale_dropped: 0, brief: { status: 'failed', error: 'response failed validation: summary: too short' } });
    const { unmount } = renderProjectPage(<OverviewPage />);
    expect(await screen.findByText('The brief of this analysis was not written: response failed validation: summary: too short.')).toBeInTheDocument();
    unmount();
    withRun({ requested: false, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: 0 });
    renderProjectPage(<OverviewPage />);
    await screen.findByTestId('analysis-strip');
    expect(screen.queryByText("The model's reading of this analysis")).toBeNull();
  });
});
