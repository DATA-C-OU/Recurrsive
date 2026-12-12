/**
 * Users: a role is given only after the page says what it allows and it is
 * confirmed; disabling and deleting say what they do before they do it; an
 * account that signs in through single sign-on has no password to reset.
 * Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import UsersPage from '../../app/users/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { User } from '../../lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const user = (id: string, username: string, extra: Partial<User> = {}): User => ({
  id, username, email: `${username}@example.org`, role: 'viewer', displayName: '', status: 'active', authMethod: 'local',
  createdAt: '2026-12-01T07:00:00.000Z', updatedAt: '2026-12-01T07:00:00.000Z', ...extra,
});

const sent: { url: string; method: string; body: unknown }[] = [];
function serve(users: User[]) {
  sent.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      sent.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return Promise.resolve(method === 'DELETE' ? jsonResponse(null, 204) : jsonResponse({ data: users[1] }));
    }
    return Promise.resolve(answerProjects(url) ?? (url.startsWith('/api/v1/users') ? jsonResponse({ data: users, total: users.length }) : jsonResponse({ data: [], total: 0 })));
  });
}

describe('Users page', () => {
  beforeEach(() => goTo('/users'));

  it('asks before giving a role, saying what it allows', async () => {
    serve([user('u1', 'ada', { role: 'admin' }), user('u2', 'grace')]);
    render(<UsersPage />, { wrapper: ProjectsProvider });
    const select = await screen.findByLabelText('Role for grace');
    fireEvent.change(select, { target: { value: 'admin' } });
    const ask = screen.getByRole('group', { name: 'Make grace an admin' });
    expect(ask).toHaveTextContent(/people, invitations, single sign-on, every API key/);
    expect(sent).toEqual([]);
    // keeping it changes nothing
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep viewer' }));
    expect(screen.queryByRole('group', { name: 'Make grace an admin' })).not.toBeInTheDocument();
    expect(select).toHaveValue('viewer');
    // confirming sends the role
    fireEvent.change(select, { target: { value: 'analyst' } });
    fireEvent.click(within(screen.getByRole('group', { name: 'Make grace an analyst' })).getByRole('button', { name: 'Change role' }));
    expect(await screen.findByText('grace is now an analyst.')).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/users/u2', method: 'PUT', body: { role: 'analyst' } }]);
  });

  it('says what disabling and deleting do before doing it', async () => {
    serve([user('u1', 'ada', { role: 'admin' }), user('u2', 'grace')]);
    render(<UsersPage />, { wrapper: ProjectsProvider });
    fireEvent.click(await screen.findByRole('button', { name: 'Disable grace' }));
    expect(screen.getByText(/grace cannot sign in, and their sessions and API keys stop working/)).toBeInTheDocument();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Disable account' }));
    expect(await screen.findByText('grace is disabled.')).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/users/u2', method: 'PUT', body: { status: 'disabled' } }]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete user grace' }));
    expect(screen.getByText(/To keep the account, disable it instead/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete user' }));
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/users/u2', method: 'DELETE', body: undefined }));
  });

  it('offers no password reset to an account that signs in through single sign-on, nor any change to your own', async () => {
    serve([user('u1', 'ada', { role: 'admin' }), user('u3', 'linus', { authMethod: 'sso' })]);
    render(<UsersPage />, { wrapper: ProjectsProvider });
    const list = await screen.findAllByRole('listitem');
    const linus = list.find((li) => li.textContent?.includes('@linus'))!;
    expect(within(linus).queryByRole('button', { name: /Reset password/ })).not.toBeInTheDocument();
    expect(within(linus).getByText(/single sign-on/)).toBeInTheDocument();
    const ada = list.find((li) => li.textContent?.includes('@ada'))!;
    expect(within(ada).getByLabelText('Role for ada')).toBeDisabled();
    expect(within(ada).queryByRole('button', { name: /Disable|Delete/ })).not.toBeInTheDocument();
  });
});
