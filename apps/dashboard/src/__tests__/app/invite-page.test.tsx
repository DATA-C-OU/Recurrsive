/**
 * The invite page: an invite creates a new account. Someone already signed
 * in is told so and offered to sign out, instead of being sent away; someone
 * signed out gets the form. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AcceptInvitePage from '../../app/invite/[token]/page';
import { jsonResponse } from '../fixtures';
import { nav } from '../navigation';

let user: { userId: string; username: string; role: string } | null = null;
const logout = vi.fn(async () => { user = null; });
const refresh = vi.fn(async () => { user = { userId: 'u9', username: 'grace', role: 'analyst' }; });
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user, loading: false, logout, refresh }) }));
const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

beforeEach(() => {
  user = null;
  logout.mockClear();
  refresh.mockClear();
  nav.params = { token: 'a'.repeat(64) };
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/validate')) return Promise.resolve(jsonResponse({ data: { email: 'grace@example.com', role: 'analyst', expiresAt: '2026-12-31T00:00:00.000Z' } }));
    if (u.includes('/accept') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { user: { id: 'u9', username: 'grace', role: 'analyst' } } }, 201));
    return Promise.resolve(jsonResponse({ data: null }));
  });
});

describe('opening an invite link', () => {
  it('tells someone already signed in that it creates a new account, and offers to sign out', async () => {
    user = { userId: 'u1', username: 'ada', role: 'admin' };
    render(<AcceptInvitePage />);
    expect(await screen.findByRole('heading', { name: 'You are signed in as ada' })).toBeInTheDocument();
    expect(screen.getByText(/This invite creates a new account for/)).toHaveTextContent('grace@example.com');
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stay signed in and go to the dashboard' })).toHaveAttribute('href', '/');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and accept the invite' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('gives someone signed out the form, and opens the dashboard once the account exists', async () => {
    render(<AcceptInvitePage />);
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'grace' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'A-long-enough-passw0rd!' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'A-long-enough-passw0rd!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept invite and create account' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/'));
    expect(refresh).toHaveBeenCalledTimes(1);
    // The account it just created is not mistaken for "someone already signed in"
    expect(screen.queryByText(/You are signed in as/)).not.toBeInTheDocument();
  });
});
