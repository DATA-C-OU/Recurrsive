/**
 * The page header: title, the project breadcrumb and switcher on a project's
 * pages, project-scoped search, the account menu and the command palette.
 */

import { ProjectsProvider } from '@/lib/projects-context';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Header, { switchProjectPath } from '../../components/header';
import { goTo, nav } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';
import { THEME_SCRIPT } from '../../../../../packages/brand/theme';

const logout = vi.fn();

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


describe('Header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(answerProjects(String(url), [PROJECT, { ...PROJECT, id: 'p2', name: 'Website', slug: 'website', branch: null }]) ?? jsonResponse({ data: [], total: 0 })),
    );
  });

  it('renders title and subtitle', () => {
    render(<Header title="Analytics" subtitle="Analysis runs" />, { wrapper: ProjectsProvider });
    expect(screen.getByRole('heading', { level: 1, name: 'Analytics' })).toBeInTheDocument();
    // the tab is named for the page: tabs and the history tell pages apart by it
    expect(document.title).toMatch(/^Analytics · .*Recurrsive$/);
    expect(screen.getByText('Analysis runs')).toBeInTheDocument();
  });

  it('has no AI assistant control (there is no chat endpoint)', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    expect(screen.queryByText(/AI Assist/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/AI assistant/i)).not.toBeInTheDocument();
  });

  it("searches the project's system map on Enter, on a project's pages only", async () => {
    render(<Header title="Projects" />, { wrapper: ProjectsProvider });
    expect(screen.queryByLabelText("Search this project's system map")).not.toBeInTheDocument();

    goTo(`/projects/${PROJECT.slug}/findings`);
    render(<Header title="Findings" />, { wrapper: ProjectsProvider });
    const input = await screen.findByLabelText("Search this project's system map");
    fireEvent.change(input, { target: { value: 'lockfile' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(nav.push).toHaveBeenCalledWith(`/projects/${PROJECT.slug}/system-map?tab=search&q=lockfile`);
  });

  it("names the project in a breadcrumb, and switches to the same page of another project", async () => {
    goTo(`/projects/${PROJECT.slug}/opportunities/opp-1`);
    render(<Header title="Opportunity" />, { wrapper: ProjectsProvider });
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs).toHaveTextContent('Projects');
    const select = screen.getByRole('combobox', { name: /Project \(switch to another project\)/ });
    expect(select).toHaveValue(PROJECT.slug);
    fireEvent.change(select, { target: { value: 'website' } });
    // the same section, not the same record: an opportunity of one project is not in another
    expect(nav.push).toHaveBeenCalledWith('/projects/website/opportunities');
  });

  it('shows no breadcrumb on workspace pages', () => {
    render(<Header title="Rules" />, { wrapper: ProjectsProvider });
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });

  it('switchProjectPath keeps the section and drops the record', () => {
    expect(switchProjectPath('/projects/a/findings/f-1', 'a', 'b')).toBe('/projects/b/findings');
    expect(switchProjectPath('/projects/a', 'a', 'b')).toBe('/projects/b');
    expect(switchProjectPath('/projects/a/history', 'a', 'b')).toBe('/projects/b/history');
  });

  // WCAG 2.5.3, Label in Name: a person who says what they see ("click admin admin") reaches the button. The name and the
  // role were two boxes with nothing between them, so the words shown were "adminadmin", found by the browser sweep
  it('says, in the name of the account button, any words it shows', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    const button = screen.getByRole('button', { name: 'admin admin account menu' });
    const shown = (button.textContent ?? '').replace(/\s+/g, ' ').trim();
    expect(button.getAttribute('aria-label')).toContain(shown);
  });

  it('draws every page in the theme chosen in the account menu, and remembers it', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /account menu/ }));
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
    // what the page is told before it is drawn, on the next visit
    delete document.documentElement.dataset['theme'];
    new Function(THEME_SCRIPT)();
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Light' }));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });

  it('opens the account menu and moves focus into it', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /account menu/i }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Your account', 'Keyboard shortcuts', 'Sign out']);
    expect(document.activeElement).toBe(items[0]);
    expect(screen.getByRole('menuitem', { name: 'Your account' })).toHaveAttribute('href', '/account');
  });

  it('signs out through the server and returns to /login', async () => {
    logout.mockResolvedValueOnce({ revoked: true, message: null });
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /account menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/login'));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('tells the login page when the server could not confirm the sign-out', async () => {
    logout.mockResolvedValueOnce({ revoked: false, message: 'store unavailable' });
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: /account menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/login?logout_error=store%20unavailable'));
  });

  it('opens the command palette with Ctrl+K and closes it with Escape', async () => {
    goTo(`/projects/${PROJECT.slug}`);
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    await screen.findByRole('navigation', { name: 'Breadcrumb' });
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
    expect(nav.push).toHaveBeenCalledWith('/rules');
  });

  it('says when updates are paused (here: no connection) and what to do', () => {
    render(<Header title="Test" />, { wrapper: ProjectsProvider });
    expect(screen.getByRole('status')).toHaveAttribute('title', 'No connection for live updates. Reload a page to see what changed elsewhere.');
    expect(screen.getByRole('status')).toHaveTextContent(/^Updates paused/);
  });
});
