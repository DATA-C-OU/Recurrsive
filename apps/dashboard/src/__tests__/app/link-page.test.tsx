/**
 * The page of a link an admin handed over: to join, or to choose a new
 * password. The token is read from after the `#` and sent in a request's
 * body, never in an address. Someone else signed in here is told whom the
 * link is for. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import LinkPage from '../../app/link/page';
import { fetchMock, jsonResponse } from '../fixtures';
import { nav } from '../navigation';

type Who = { userId: string; username: string; role: string } | null;
let user: Who = null;
const logout = vi.fn(async () => { user = null; });
const refresh = vi.fn(async () => { user = { userId: 'u9', username: 'grace', role: 'analyst' }; });
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user, loading: false, logout, refresh }) }));

const TOKEN = 'a'.repeat(64);
const PASSWORD = 'A-long-enough-passw0rd!';
const sent: Array<{ url: string; body: unknown }> = [];
let opens: object;

function openAt(hash: string) {
  window.history.replaceState(null, '', `/link${hash}`);
  render(<LinkPage />);
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  user = null;
  sent.length = 0;
  logout.mockClear();
  refresh.mockClear();
  opens = { kind: 'join', email: 'grace@example.com', role: 'analyst', username: null, expiresAt: '2026-12-31T00:00:00.000Z' };
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (String(url).endsWith('/links/open')) return Promise.resolve(jsonResponse({ data: opens }));
    if (String(url) === '/api/auth/link') return Promise.resolve(jsonResponse({ data: { user: { id: 'u9', username: 'grace', role: 'analyst' } } }));
    return Promise.resolve(jsonResponse({ data: null }));
  });
});

describe('opening a link', () => {
  it('to join: an account is made with the username and password chosen, and the dashboard opens', async () => {
    openAt(`#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(sent[0]).toEqual({ url: '/api/v1/links/open', body: { token: TOKEN } });
    type('Username', 'grace');
    type('Password', PASSWORD);
    type('The same password again', `${PASSWORD}?`);
    fireEvent.click(screen.getByRole('button', { name: 'Create the account and sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('The two passwords are not the same.');
    expect(sent).toHaveLength(1);
    type('The same password again', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Create the account and sign in' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/'));
    expect(sent[1]).toEqual({ url: '/api/auth/link', body: { token: TOKEN, password: PASSWORD, username: 'grace' } });
    // The account it just made is not mistaken for "someone else is signed in"
    expect(screen.queryByText(/You are signed in as/)).not.toBeInTheDocument();
    expect(sent.some((r) => r.url.includes(TOKEN))).toBe(false);
  });

  it('to a new password: only the password is chosen, and the link says whose', async () => {
    opens = { kind: 'password', email: 'grace@example.com', role: 'analyst', username: 'grace', expiresAt: '2026-12-31T00:00:00.000Z' };
    openAt(`#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument();
    type('New password', PASSWORD);
    type('The same password again', PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Save the password and sign in' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/auth/link', body: { token: TOKEN, password: PASSWORD } }));
  });

  it('tells someone else signed in here whom it is for, and offers to sign out; whose it is goes on', async () => {
    user = { userId: 'u1', username: 'ada', role: 'admin' };
    openAt(`#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'You are signed in as ada' })).toBeInTheDocument();
    expect(screen.getByText(/This link makes a new account, for grace@example.com\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stay signed in and go to the dashboard' })).toHaveAttribute('href', '/');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out and go on' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('is said not to be whole without its end, and is read once the end is there', async () => {
    openAt('');
    expect(await screen.findByText('This link is not whole')).toBeInTheDocument();
    expect(sent).toEqual([]);
    act(() => { window.location.hash = TOKEN; });
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
  });

  it('that was used or ran out says so in the server\'s words, with the way to sign in', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ error: 'Gone', message: 'Its time ran out. Ask an admin for a new link.', code: 'LINK_EXPIRED' }, 410)));
    openAt(`#${TOKEN}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This link cannot be usedIts time ran out\. Ask an admin for a new link\.$/);
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login');
  });
});
