/**
 * Tests for the AuthGuard component.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuthGuard } from '../../components/auth-guard';

// Track mock values so we can change them per test
let mockUser: { id: string; username: string; role: string } | null = null;
let mockLoading = false;
const mockReplace = vi.fn();
let mockPath = '/';

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    loading: mockLoading,
    error: null,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
}));

describe('AuthGuard', () => {
  beforeEach(() => {
    mockUser = null;
    mockLoading = false;
    mockPath = '/';
    mockReplace.mockClear();
  });

  it('shows loading spinner when auth is loading', () => {
    mockLoading = true;
    render(<AuthGuard><div>Protected</div></AuthGuard>);
    expect(screen.getByRole('status')).toHaveTextContent('Checking your session…');
    expect(screen.queryByText('Protected')).not.toBeInTheDocument();
  });

  it('redirects to login when user is not authenticated', () => {
    mockUser = null;
    render(<AuthGuard><div>Protected</div></AuthGuard>);
    expect(mockReplace).toHaveBeenCalledWith('/login?redirect=%2F');
    expect(screen.queryByText('Protected')).not.toBeInTheDocument();
  });

  it('renders children when user is authenticated', () => {
    mockUser = { id: '1', username: 'admin', role: 'admin' };
    render(<AuthGuard><div>Protected</div></AuthGuard>);
    expect(screen.getByText('Protected')).toBeInTheDocument();
  });

  it('does not redirect when user is authenticated', () => {
    mockUser = { id: '1', username: 'admin', role: 'admin' };
    render(<AuthGuard><div>Protected</div></AuthGuard>);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('sends someone signed in away from the sign-in pages', () => {
    mockUser = { id: '1', username: 'admin', role: 'admin' };
    for (const path of ['/login', '/setup']) {
      mockPath = path;
      mockReplace.mockClear();
      const { unmount } = render(<AuthGuard><div>Sign in</div></AuthGuard>);
      expect(mockReplace).toHaveBeenCalledWith('/');
      expect(screen.queryByText('Sign in')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('shows an invite link to whoever opens it, signed in or not: never a silent redirect', () => {
    mockPath = '/invite/0123abcd';
    mockUser = { id: '1', username: 'admin', role: 'admin' };
    const signedIn = render(<AuthGuard><div>The invite</div></AuthGuard>);
    expect(screen.getByText('The invite')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
    signedIn.unmount();
    mockUser = null;
    render(<AuthGuard><div>The invite</div></AuthGuard>);
    expect(screen.getByText('The invite')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
