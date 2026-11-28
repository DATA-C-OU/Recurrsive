/**
 * Tests for the Header component.
 */

import { ProjectsProvider } from '@/lib/projects-context';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Header from '../../components/header';

vi.mock('../../hooks/useWebSocket', () => ({
  useWebSocket: () => ({ status: 'connected' as const, clientCount: 3, send: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }),
}));

vi.mock('../../components/LiveIndicator', () => ({
  LiveIndicator: ({ status }: { status: string }) => <span data-testid="live-indicator">{status}</span>,
}));

const logout = vi.fn();
const replace = vi.fn();
const push = vi.fn();

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { userId: 'user-abc123', username: 'admin', role: 'admin' },
    loading: false,
    submitting: false,
    error: null,
    login: vi.fn(),
    logout,
    refresh: vi.fn(),
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders title and subtitle', () => {
    render(<Header title="Analytics" subtitle="Analysis runs" />, { wrapper: ProjectsProvider });
    expect(screen.getByRole('heading', { level: 1, name: 'Analytics' })).toBeInTheDocument();
    expect(screen.getByText('Analysis runs')).toBeInTheDocument();
  });

  it('has no AI assistant control (there is no chat endpoint)', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    expect(screen.queryByText(/AI Assist/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/AI assistant/i)).not.toBeInTheDocument();
  });

  it('searches on Enter', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    const input = screen.getByLabelText('Search');
    fireEvent.change(input, { target: { value: 'lockfile' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/search?q=lockfile');
  });

  it('opens the account menu and moves focus into it', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(2);
    expect(document.activeElement).toBe(items[0]);
  });

  it('signs out through the server and returns to /login', async () => {
    logout.mockResolvedValueOnce({ revoked: true, message: null });
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('tells the login page when the server could not confirm the sign-out', async () => {
    logout.mockResolvedValueOnce({ revoked: false, message: 'store unavailable' });
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /Account menu/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?logout_error=store%20unavailable'));
  });

  it('opens the command palette with Ctrl+K and closes it with Escape', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Go to page' })).toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: 'Search pages' });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'opport' } });
    expect(screen.getByRole('option', { name: 'Opportunities' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('navigates to the active palette option on Enter', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox', { name: 'Search pages' });
    fireEvent.change(input, { target: { value: 'rules' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/rules');
  });

  it('renders the live indicator', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    expect(screen.getByTestId('live-indicator')).toBeInTheDocument();
  });
});
