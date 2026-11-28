/**
 * First run: an analyst analyses a repository from the Overview itself and
 * the overview appears when the run completes. Only fetch (the network) is
 * replaced; the page, providers and API client are the real ones.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import OverviewPage from '../../app/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Role } from '../../lib/auth-context';
import { jsonResponse } from '../fixtures';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ana', role: 'analyst' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

describe('Overview on first run', () => {
  let analysed = false;
  let statusCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    analysed = false;
    statusCalls = 0;
    auth.user = { userId: 'u1', username: 'ana', role: 'analyst' };
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === '/api/v1/analyze' && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ message: 'Analysis started', project: { id: 'p1', name: 'repo', slug: 'repo' }, status: { phase: 'collecting' } }, 202));
      }
      if (u.startsWith('/api/v1/analysis/status')) {
        statusCalls++;
        const finished = analysed && statusCalls > 2;
        return Promise.resolve(jsonResponse({ data: { phase: finished ? 'complete' : analysed ? 'analyzing' : 'idle', progress: finished ? 100 : 50, message: finished ? 'Analysis complete' : 'Analysing…', startedAt: null, completedAt: null, error: null, project_id: analysed ? 'p1' : null, running: finished || !analysed ? null : { projectId: 'p1', name: 'repo', trigger: 'manual' }, queued: 0 } }));
      }
      if (u.startsWith('/api/v1/analysis/history')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
      if (u.startsWith('/api/v1/projects')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
  });

  it('analyses a pasted git URL and follows the run', async () => {
    render(<OverviewPage />, { wrapper: ProjectsProvider });
    const input = await screen.findByLabelText('Git URL');
    fireEvent.change(input, { target: { value: 'https://github.com/org/repo' } });
    analysed = true;
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u, init]) => String(u) === '/api/v1/analyze' && init?.method === 'POST');
      expect(call && JSON.parse(String(call[1].body))).toEqual({ gitUrl: 'https://github.com/org/repo' });
    });
    // progress is shown, then the history is read again once the run completes
    await screen.findByRole('progressbar', { name: 'Analysis progress' });
    const historyCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).startsWith('/api/v1/analysis/history')).length;
    const before = historyCalls();
    await waitFor(() => expect(historyCalls()).toBeGreaterThan(before), { timeout: 8000 });
  });

  it('tells viewers who runs the first analysis', async () => {
    auth.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<OverviewPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/An analyst or admin runs the first analysis/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Git URL')).toBeNull();
  });
});
