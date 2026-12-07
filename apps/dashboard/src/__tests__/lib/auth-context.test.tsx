/**
 * The auth context never sees the token: it asks /api/auth/session who is
 * signed in and signs in/out through the dashboard's route handlers.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { AuthProvider, useAuth, type AuthContextValue, type LogoutResult } from '../../lib/auth-context';
import { jsonResponse } from '../fixtures';

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
let api: AuthContextValue | null = null;
const capture = (a: AuthContextValue) => {
  api = a;
};

function AuthConsumer({ onAuth = capture }: { onAuth?: (a: AuthContextValue) => void }) {
  const auth = useAuth();
  useEffect(() => onAuth(auth));
  if (auth.loading) return <div>Loading...</div>;
  return (
    <div>
      {auth.error && <span data-testid="error">{auth.error}</span>}
      {auth.user ? <span data-testid="user">{`${auth.user.username}:${auth.user.role}`}</span> : <span>Not authenticated</span>}
    </div>
  );
}

function renderProvider() {
  return render(
    <AuthProvider>
      <AuthConsumer />
    </AuthProvider>,
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    localStorage.clear();
    api = null;
  });

  it('resolves the signed-in user from /api/auth/session', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: { id: 'user-admin', username: 'admin', role: 'admin' } } }));
    renderProvider();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(await screen.findByTestId('user')).toHaveTextContent('admin:admin');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/auth/session');
  });

  it('is signed out when there is no session', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: null } }));
    renderProvider();
    expect(await screen.findByText('Not authenticated')).toBeInTheDocument();
  });

  it('reports a failed session check instead of pretending', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Bad Gateway', message: 'API server unreachable' }, 502));
    renderProvider();
    expect(await screen.findByTestId('error')).toHaveTextContent('API server unreachable');
  });

  it('logs in through /api/auth/login and stores nothing in localStorage', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: null } }));
    renderProvider();
    await screen.findByText('Not authenticated');

    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: { id: 'u1', username: 'ana', role: 'analyst' } } }));
    let ok = false;
    await act(async () => {
      ok = await api!.login('ana', 'correct horse battery');
    });
    expect(ok).toBe(true);
    expect(screen.getByTestId('user')).toHaveTextContent('ana:analyst');
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe('/api/auth/login');
    expect(JSON.parse(init.body)).toEqual({ username: 'ana', password: 'correct horse battery' });
    expect(localStorage.length).toBe(0);
    expect(document.cookie).not.toContain('recurrsive_token');
  });

  it("shows the server's message for a rejected login", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: null } }));
    renderProvider();
    await screen.findByText('Not authenticated');
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Unauthorized', message: 'Invalid username or password' }, 401));
    await act(async () => {
      await api!.login('ana', 'wrong');
    });
    expect(screen.getByTestId('error')).toHaveTextContent('Invalid username or password');
  });

  it('logs out through /api/auth/logout and reports whether the server revoked the session', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { user: { id: 'u1', username: 'ana', role: 'analyst' } } }));
    renderProvider();
    await screen.findByTestId('user');
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: { revoked: true, message: null } }));
    let result: LogoutResult | null = null;
    await act(async () => {
      result = await api!.logout();
    });
    expect(result).toEqual({ revoked: true, message: null });
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/auth/logout');
    expect(fetchMock.mock.calls[1]![1].method).toBe('POST');
    await waitFor(() => expect(screen.getByText('Not authenticated')).toBeInTheDocument());
  });

  it('useAuth throws outside the provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<AuthConsumer />)).toThrow();
    spy.mockRestore();
  });
});
