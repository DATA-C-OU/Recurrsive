/**
 * The project level: the project comes from the address (every request
 * names it), an old link by id shows the slug, an unknown project says so,
 * the project is remembered for old addresses, tabs are links, and deleting
 * the project takes typing its name. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProjectLayout from '../../app/projects/[project]/layout';
import ProjectSettingsPage from '../../app/projects/[project]/settings/page';
import ProjectHistoryPage from '../../app/projects/[project]/history/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Role } from '../../lib/auth-context';
import { jsonResponse } from '../fixtures';
import { goTo, nav } from '../navigation';
import { PROJECT, answerProjects, renderProjectPage } from '../project-page';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'admin' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));
const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

function serve(extra: (url: string, init?: RequestInit) => Response | null = () => null) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    Promise.resolve(answerProjects(String(url)) ?? extra(String(url), init) ?? jsonResponse({ data: [], total: 0 })),
  );
}

function Probe() {
  return <p>project page</p>;
}

describe('the project layout', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
    document.cookie = 'recurrsive_project=; max-age=0; path=/';
    serve();
  });

  it('says when the address names no project, with the way to all projects', async () => {
    goTo('/projects/gone');
    render(<ProjectLayout><Probe /></ProjectLayout>, { wrapper: ProjectsProvider });
    expect(await screen.findByText('No project “gone”')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all projects' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('project page')).not.toBeInTheDocument();
  });

  it('shows an older link by id under the project slug, keeping the page and its query', async () => {
    goTo(`/projects/${PROJECT.id}/findings`);
    window.history.replaceState(null, '', '/?severity=high');
    render(<ProjectLayout><Probe /></ProjectLayout>, { wrapper: ProjectsProvider });
    await screen.findByText('project page');
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/projects/${PROJECT.slug}/findings?severity=high`));
    window.history.replaceState(null, '', '/');
  });

  it('remembers the project opened, for old addresses', async () => {
    renderProjectPage(<Probe />);
    await screen.findByText('project page');
    expect(document.cookie).toContain(`recurrsive_project=${PROJECT.slug}`);
  });
});

describe('tabs', () => {
  beforeEach(() => serve());

  it('are links: the current one is marked, the first has no parameter', async () => {
    renderProjectPage(<ProjectHistoryPage />, '/history');
    const tabs = await screen.findByRole('navigation', { name: 'History views' });
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/history`);
    expect(screen.getByRole('link', { name: 'Compare runs' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/history?tab=compare`);
    expect(tabs).toBeInTheDocument();
    // one header for the page: the tab's own view adds none
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('project settings', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
  });

  it('deletes the project only once its name is typed, then returns to all projects', async () => {
    let deleted = false;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      return null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const button = await screen.findByRole('button', { name: 'Delete project' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'werhythm' } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: PROJECT.slug } });
    fireEvent.click(button);
    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/'));
  });

  it('lists the schedules that name this project, and offers a new one for it', async () => {
    serve((url) =>
      url.startsWith('/api/v1/schedules')
        ? jsonResponse({ data: [
          { id: 's1', name: 'Weekly', description: '', schedule: '0 6 * * 1', timezone: 'UTC', formats: ['html'], analyzers: [], includeExecutiveSummary: false, projectId: PROJECT.id, reanalyze: true, status: 'active', lastRunAt: null, nextRunAt: '2026-12-07T06:00:00.000Z', totalRuns: 0, createdAt: '', updatedAt: '' },
          { id: 's2', name: 'Other project', description: '', schedule: '0 7 * * 1', timezone: 'UTC', formats: ['html'], analyzers: [], includeExecutiveSummary: false, projectId: 'p9', reanalyze: true, status: 'active', lastRunAt: null, nextRunAt: null, totalRuns: 0, createdAt: '', updatedAt: '' },
        ], total: 2 })
        : null,
    );
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    expect(await screen.findByText(/Weekly/)).toBeInTheDocument();
    expect(screen.queryByText(/Other project/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New schedule for this project/ })).toHaveAttribute('href', `/scheduling?project=${PROJECT.slug}`);
  });

  it('shows no danger zone to analysts', async () => {
    auth.user = { userId: 'u2', username: 'ana', role: 'analyst' };
    serve();
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    await screen.findByRole('heading', { name: 'Repository' });
    expect(screen.queryByRole('button', { name: 'Delete project' })).not.toBeInTheDocument();
  });
});
