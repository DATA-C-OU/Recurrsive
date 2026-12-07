/**
 * Schedules: every schedule reports on one project. The form takes the
 * project a project's settings sent (`?project=<slug>`), picks the only one
 * of a one-project workspace, otherwise asks, and says to add a project when
 * there is none. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SchedulingPage from '../../app/scheduling/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Project } from '@/lib/api';
import { jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));
const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
const OTHER: Project = { ...PROJECT, id: 'p2', name: 'Caime', slug: 'caime', repository: 'https://github.com/org/caime', branch: null };

let posted: Record<string, unknown> | null = null;
function serve(projects: Project[]) {
  posted = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/v1/schedules' && init?.method === 'POST') {
      posted = JSON.parse(String(init.body));
      return Promise.resolve(jsonResponse({ data: { id: 's1' } }, 201));
    }
    if (u.startsWith('/api/v1/schedules')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    return Promise.resolve(answerProjects(u, projects) ?? jsonResponse({ data: [], total: 0 }));
  });
}

function show() {
  return render(<SchedulingPage />, { wrapper: ProjectsProvider });
}

describe('a new schedule', () => {
  beforeEach(() => goTo('/scheduling'));

  it("opens with the project a project's settings sent, and names it in the request", async () => {
    serve([PROJECT, OTHER]);
    goTo(`/scheduling?project=${OTHER.slug}`);
    show();
    const select = await screen.findByLabelText('Project');
    await waitFor(() => expect(select).toHaveValue(OTHER.id));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Weekly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => expect(posted).toMatchObject({ name: 'Weekly', projectId: OTHER.id, reanalyze: true }));
  });

  it('asks which project when there are several, and offers no "whichever" choice', async () => {
    serve([PROJECT, OTHER]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New schedule' }));
    const select = await screen.findByLabelText('Project');
    await screen.findByRole('option', { name: OTHER.name });
    expect(select).toHaveValue('');
    expect(select).toBeRequired();
    expect(screen.getByRole('option', { name: 'Choose a project' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: /most recently/i })).not.toBeInTheDocument();
  });

  it('picks the only project of a one-project workspace', async () => {
    serve([PROJECT]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New schedule' }));
    await waitFor(() => expect(screen.getByLabelText('Project')).toHaveValue(PROJECT.id));
  });

  it('says to add a project first when there is none', async () => {
    serve([]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New schedule' }));
    expect(await screen.findByText(/A schedule reports on a project/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a project' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: 'Create schedule' })).not.toBeInTheDocument();
  });
});
