/**
 * Tests for the Providers component.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Providers } from '../../components/providers';

// Mock AuthProvider and AuthGuard to isolate Providers component
vi.mock('@/lib/auth-context', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="auth-provider">{children}</div>
  ),
  useAuth: () => ({
    user: { id: '1', username: 'admin', role: 'admin' },
    loading: false,
    error: null,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('@/components/auth-guard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="auth-guard">{children}</div>
  ),
}));

describe('Providers', () => {
  it('renders children inside provider hierarchy', () => {
    render(
      <Providers personal={false} commit={null}>
        <div data-testid="child">Hello</div>
      </Providers>
    );
    expect(screen.getByTestId('child')).toBeInTheDocument();
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });

  it('follow the theme on every page, chosen in this tab or another', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#f9fafb">';
    localStorage.setItem('theme', 'dark');
    const { unmount } = render(<Providers personal={false} commit={null}><p>a page</p></Providers>);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(getComputedStyle(document.body).backgroundColor);
    localStorage.removeItem('theme');
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'theme' })); });
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    unmount();
  });

  it('wraps children in AuthProvider', () => {
    render(
      <Providers personal={false} commit={null}>
        <div>Content</div>
      </Providers>
    );
    expect(screen.getByTestId('auth-provider')).toBeInTheDocument();
  });

  it('wraps children in AuthGuard', () => {
    render(
      <Providers personal={false} commit={null}>
        <div>Content</div>
      </Providers>
    );
    expect(screen.getByTestId('auth-guard')).toBeInTheDocument();
  });

  it('nests AuthGuard inside AuthProvider', () => {
    render(
      <Providers personal={false} commit={null}>
        <div>Content</div>
      </Providers>
    );
    const authProvider = screen.getByTestId('auth-provider');
    const authGuard = screen.getByTestId('auth-guard');
    expect(authProvider.contains(authGuard)).toBe(true);
  });
});
