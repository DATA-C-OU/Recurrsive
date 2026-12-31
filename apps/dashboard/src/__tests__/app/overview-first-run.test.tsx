/**
 * First run: with no project yet, the workspace's home (Projects) lets an
 * analyst analyze a repository there; when the run completes, its project
 * opens. Only fetch (the network) is replaced; the page, providers and API
 * client are the real ones.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProjectsPage from '../../app/page';
import { nav } from '../navigation';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Role } from '../../lib/auth-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { PROJECT } from '../project-page';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ana', role: 'analyst' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));


describe('Projects on first run', () => {
  let analyzed = false;
  let statusCalls = 0;

  beforeEach(() => {
    localStorage.clear();
    analyzed = false;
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
        const finished = analyzed && statusCalls > 2;
        return Promise.resolve(jsonResponse({ data: { phase: finished ? 'complete' : analyzed ? 'analyzing' : 'idle', progress: finished ? 100 : 50, message: finished ? 'Analysis complete' : 'Analyzing…', startedAt: null, completedAt: null, error: null, project_id: analyzed ? 'p1' : null, running: finished || !analyzed ? null : { projectId: 'p1', name: 'repo', trigger: 'manual' }, queued: 0 } }));
      }
      if (u.startsWith('/api/v1/analysis/history')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
      // As the server answers: the project is in the list from the moment it is added, before its analysis ends
      if (u.startsWith('/api/v1/projects')) return Promise.resolve(jsonResponse(analyzed ? { data: [{ ...PROJECT, name: 'repo', slug: 'repo', healthScore: null, lastAnalysis: null }], total: 1 } : { data: [], total: 0 }));
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
  });

  it('analyses a pasted git URL and follows the run', async () => {
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    const input = await screen.findByLabelText(/Repository: its git URL/);
    fireEvent.change(input, { target: { value: 'https://github.com/org/repo' } });
    analyzed = true;
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u, init]) => String(u) === '/api/v1/analyze' && init?.method === 'POST');
      expect(call && JSON.parse(String(call[1].body))).toEqual({ gitUrl: 'https://github.com/org/repo' });
    });
    // progress is shown where the project was added, though the list already has it, then the project opens when the run completes
    await screen.findByRole('progressbar', { name: 'Analysis progress' });
    expect(screen.getByText('Analyzing your first project')).toBeInTheDocument();
    // What is asked now is to wait: the form is gone, and the page says the project opens by itself
    expect(screen.queryByLabelText(/Repository: its git URL/)).toBeNull();
    expect(screen.getByText(/is cloning and analyzing it, usually in under a minute\. It opens by itself when that is done\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add projects' })).toBeNull();
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/projects/repo'));
  });

  it('analyzes what the field holds when it is sent, however it got there, and waits for nothing to enable its button', async () => {
    render(<ProjectsProvider><ProjectsPage /></ProjectsProvider>);
    const input = await screen.findByLabelText<HTMLTextAreaElement>(/Repository: its git URL/);
    const button = screen.getByRole('button', { name: 'Analyze' });
    // Not disabled for an empty field: the browser says what is missing, at the field
    expect(button).toBeEnabled();
    expect(input).toBeRequired();
    fireEvent.submit(input.closest('form')!);
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/analyze')).toBe(false);
    // Filled without a key pressed or an event sent, as a tool that drives the browser does
    input.value = 'https://github.com/org/repo.git';
    analyzed = true;
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(fetchMock.mock.calls.find(([url]) => url === '/api/v1/analyze')?.[1]?.body).toBe(JSON.stringify({ gitUrl: 'https://github.com/org/repo.git' })));
  });

  it('tells viewers who runs the first analysis', async () => {
    auth.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/An analyst or admin adds the first repository/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Repository: its git URL/)).toBeNull();
  });
});
