/**
 * A failed analysis changes nothing on the server, so the Overview and
 * Reports describe the last successful run and say that a newer one failed
 * and why, instead of showing its zeros; Analytics charts successful runs
 * only; a report downloads for the selected project. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import OverviewPage from '../../app/projects/[project]/page';
import ReportsPage from '../../app/projects/[project]/reports/page';
import { PROJECT, answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const OK = { id: 'r1', startedAt: '2026-12-01T07:00:00.000Z', completedAt: '2026-12-01T07:00:30.000Z', durationMs: 30000, findingCount: 20, opportunityCount: 12, includeReasoning: false, status: 'success', error: null };
const FAILED = { id: 'r2', startedAt: '2026-12-02T07:00:00.000Z', completedAt: '2026-12-02T07:00:01.000Z', durationMs: 1000, findingCount: 0, opportunityCount: 0, includeReasoning: false, status: 'error', error: 'Cloning the repository failed: authentication required' };

function serve(history: unknown[], status: Record<string, unknown> = {}) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    // What to do now is its own read, and these tests are about another part of the page
    if (u.startsWith('/api/v1/inbox')) return Promise.resolve(jsonResponse({ data: { sections: [], next: null, open: 0, gate: { verdict: 'pass', summary: 'The gate passes.', not_judged: [] }, analyzed_at: '2026-12-01T07:00:30.000Z' } }));
    // The gate is its own read: these tests are about another part of the page, and their server has no verdict to give
    if (u.startsWith('/api/v1/gate')) return Promise.resolve(jsonResponse({ error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet.' }, 404));
    if (u.startsWith('/api/v1/analysis/history')) return Promise.resolve(jsonResponse({ data: history, total: history.length }));
    if (u.startsWith('/api/v1/findings/summary')) return Promise.resolve(jsonResponse({ data: { total: 20, by_severity: { critical: 0, high: 4, medium: 10, low: 6 }, by_category: {}, by_analyzer: {} } }));
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: { phase: 'error', progress: 0, message: '', startedAt: null, completedAt: null, error: null, project_id: 'p1', waiting: null, running: null, queued: 0, ...status } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

describe('a failed latest analysis', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('Overview shows the last successful run and says the newer one failed, and why', async () => {
    serve([FAILED, OK]);
    renderProjectPage(<OverviewPage />);
    const banner = await screen.findByTestId('failed-run');
    expect(banner).toHaveTextContent('Cloning the repository failed: authentication required');
    expect(banner).toHaveTextContent(/Showing the last successful analysis/);
    expect(screen.getByRole('link', { name: '20 findings' })).toBeInTheDocument();
  });

  it('Overview with no successful run says so instead of zeros', async () => {
    serve([FAILED]);
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText('No successful analysis yet')).toBeInTheDocument();
    expect(screen.getByTestId('failed-run')).toHaveTextContent('No analysis of this project has succeeded yet.');
    expect(screen.queryByText(/0 findings/)).toBeNull();
  });

  it('Overview of a project whose first analysis waits its turn says so, and does not ask for what was already asked', async () => {
    serve([], { phase: 'idle', waiting: { ahead: 2 }, running: { projectId: 'p9', name: 'litellm', trigger: 'manual' }, queued: 2 });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('analysis-waiting')).toHaveTextContent('Waiting for its turn to be analyzed, behind litellm. 2 analyses run before it; one analysis runs at a time.');
    expect(await screen.findByText('Its first analysis has been asked for. This page shows what it found once it has run.')).toBeInTheDocument();
    // Nothing to press for what was already asked
    expect(screen.queryByText(/An analysis reads the repository/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Analyze' })).toBeNull();
  });

  it('Reports describe the last successful run and download for the project in the address', async () => {
    serve([FAILED, OK]);
    renderProjectPage(<ReportsPage />, '/reports');
    expect(await screen.findByText('Latest successful analysis')).toBeInTheDocument();
    expect(screen.getByText(/20 findings · 12 open opportunities/)).toBeInTheDocument();
    const link = within(screen.getByRole('list')).getByRole('link', { name: /Markdown/ });
    expect(link).toHaveAttribute('href', `/api/v1/reports/markdown?project=${PROJECT.slug}`);
  });
});
