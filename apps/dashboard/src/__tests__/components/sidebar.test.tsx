import { ProjectsProvider } from '@/lib/projects-context';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Sidebar from '../../components/sidebar';
import type { Role } from '../../lib/auth-context';
import { jsonResponse } from '../fixtures';

const auth: { user: { userId: string; username: string; role: Role } | null } = {
  user: { userId: 'u1', username: 'admin', role: 'admin' },
};
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

describe('Sidebar', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.user = { userId: 'u1', username: 'admin', role: 'admin' };
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], total: 7, limit: 1, offset: 0 })));
  });

  it('renders the brand and the section headers as buttons', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(screen.getByText('Recurrsive')).toBeInTheDocument();
    for (const label of ['Intelligence', 'Analysis', 'Operations', 'Administration']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('shows the default expanded sections and links to real pages', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    for (const label of ['Overview', 'Health', 'Timeline', 'Comparisons', 'Projects', 'Findings', 'Opportunities', 'Rules', 'System Map', 'Analytics']) {
      expect(screen.getByRole('link', { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  });

  it('expands a collapsed section from the keyboard-operable header button', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    const header = screen.getByRole('button', { name: 'Operations' });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Batch' })).toBeInTheDocument();
  });

  it('does not link to removed surfaces', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Operations' }));
    fireEvent.click(screen.getByRole('button', { name: 'Administration' }));
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    for (const removed of ['/tenants', '/data-masking', '/insights', '/executive', '/cloud', '/marketplace']) {
      expect(hrefs).not.toContain(removed);
    }
  });

  it('hides admin-only pages from viewers', () => {
    auth.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Administration' }));
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Secrets' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('shows the open opportunity count reported by the server', async () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    const link = screen.getByRole('link', { name: /^Opportunities/ });
    await waitFor(() => expect(within(link).getByLabelText('7 open opportunities')).toBeInTheDocument());
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/v1/opportunities?status=open&limit=1');
  });

  it('shows no badge when the count cannot be loaded', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ error: 'Internal', message: 'boom' }, 500)));
    render(<Sidebar />, { wrapper: ProjectsProvider });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByLabelText(/opportunities$/)).not.toBeInTheDocument();
  });

  it('renders nothing when signed out', () => {
    auth.user = null;
    const { container } = render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(container).toBeEmptyDOMElement();
  });

  it('has an operable close control for the mobile drawer', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const closers = screen.getAllByRole('button', { name: 'Close navigation' });
    expect(closers.length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Open navigation' })).toBeInTheDocument();
  });

  it('switches the project every page shows, and sends it with every API call', async () => {
    const projects = [
      { id: 'p1', name: 'api', slug: 'api', description: '', repository: 'https://git.example.com/api.git', language: 'typescript', healthScore: 80, lastAnalysis: '2026-11-27T10:00:00.000Z', createdAt: '', updatedAt: '' },
      { id: 'p2', name: 'web', slug: 'web', description: '', repository: 'https://git.example.com/web.git', language: 'typescript', healthScore: 70, lastAnalysis: '2026-11-28T10:00:00.000Z', createdAt: '', updatedAt: '' },
    ];
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse(String(url).startsWith('/api/v1/projects') ? { data: projects, total: 2 } : { data: [], total: 3, limit: 1, offset: 0 })));
    render(<Sidebar />, { wrapper: ProjectsProvider });
    const select = await screen.findByRole('combobox', { name: /Project/ });
    expect(within(select).getByRole('option', { name: 'Latest analysed (web)' })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'p1' } });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/v1/opportunities?status=open&limit=1&project=p1')).toBe(true));
    expect(localStorage.getItem('recurrsive.project')).toBe('p1');

    fireEvent.change(select, { target: { value: '' } });
    expect(localStorage.getItem('recurrsive.project')).toBeNull();
  });
});
