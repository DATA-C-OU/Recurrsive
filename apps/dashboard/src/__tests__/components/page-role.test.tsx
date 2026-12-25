/**
 * A page a role may not open says so, before anything is loaded: a bookmark
 * or a shared link to an admin page shows a viewer who may open it, not an
 * HTTP 403 and a Retry button.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Page } from '../../components/page';
import { ProjectsProvider } from '../../lib/projects-context';
import type { Role } from '../../lib/auth-context';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'viewer' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false, logout: vi.fn() }) }));

function renderAt(path: string, role: Role) {
  auth.user = { userId: 'u1', username: 'ada', role };
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ data: [], total: 0 })));
  goTo(path);
  render(
    <Page title="Users" actions={<button type="button">New user</button>}>
      <p>the list of users</p>
    </Page>,
    { wrapper: ProjectsProvider },
  );
}

describe('a page a role may not open', () => {
  it('tells a viewer who may open it, with neither its content nor its actions', () => {
    renderAt('/people', 'viewer');
    expect(screen.getByText('Only an admin can open this page')).toBeInTheDocument();
    expect(screen.getByText(/You are signed in as a viewer/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to projects' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('the list of users')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New user' })).not.toBeInTheDocument();
  });

  it('is the page itself for a role that may open it, and for pages every role may open', () => {
    renderAt('/people', 'admin');
    expect(screen.getByText('the list of users')).toBeInTheDocument();
  });

  it('asks nothing of a page every role may open', () => {
    renderAt('/rules', 'viewer');
    expect(screen.getByText('the list of users')).toBeInTheDocument();
  });
});
