/**
 * The sidebar shows the level the page belongs to: the workspace's pages
 * (projects, schedules, rules, integrations, people), or one
 * project's pages with the way back to all projects. Only fetch is replaced.
 */

import { ProjectsProvider } from '@/lib/projects-context';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Sidebar from '../../components/sidebar';
import type { Role } from '../../lib/auth-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';

const auth: { user: { userId: string; username: string; role: Role } | null } = {
  user: { userId: 'u1', username: 'admin', role: 'admin' },
};
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));


describe('Sidebar on workspace pages', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.user = { userId: 'u1', username: 'admin', role: 'admin' };
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ data: [], total: 7, limit: 1, offset: 0 })));
  });

  it('shows the workspace sections by name, and no project page', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(screen.getByText('Recurrsive')).toBeInTheDocument();
    for (const label of ['Workspace', 'Integrations', 'People']) {
      expect(screen.getByRole('region', { name: label })).toBeInTheDocument();
    }
    for (const label of ['Projects', 'Schedules', 'Rules', 'Settings', 'Webhooks', 'Notifications', 'Users', 'SSO', 'Audit trail']) {
      expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
    }
    for (const projectPage of ['Overview', 'Findings', 'Opportunities', 'History', 'System map']) {
      expect(screen.queryByRole('link', { name: new RegExp(`^${projectPage}`) })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
  });

  it('narrows to its icons, each still named, and stays so in this browser', () => {
    const first = render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.queryByText('Recurrsive')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('title', 'Users');
    first.unmount();
    render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.getByText('Recurrsive')).toBeInTheDocument();
  });

  it('counts Batch as part of Projects', () => {
    goTo('/batch');
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
  });

  it('does not link to removed surfaces', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    for (const removed of ['/tenants', '/data-masking', '/insights', '/executive', '/cloud', '/marketplace', '/findings', '/timeline']) {
      expect(hrefs).not.toContain(removed);
    }
  });

  it('hides admin-only pages from viewers', () => {
    auth.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Audit trail' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('asks for no opportunity count outside a project', async () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/opportunities'))).toBe(false);
  });

  it('renders nothing when signed out', () => {
    auth.user = null;
    const { container } = render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(container).toBeEmptyDOMElement();
  });

  it('has an operable close control for the mobile drawer', () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getAllByRole('button', { name: 'Close navigation' }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Open navigation' })).toBeInTheDocument();
  });
});

describe('Sidebar on a project page', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.user = { userId: 'u1', username: 'admin', role: 'admin' };
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ data: [], total: 7, limit: 1, offset: 0 })));
    goTo(`/projects/${PROJECT.slug}/findings`);
  });

  it("shows the project's pages, its name, and the way back to all projects", async () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/');
    expect(await screen.findByText(PROJECT.name)).toBeInTheDocument();
    const base = `/projects/${PROJECT.slug}`;
    for (const [label, href] of [['Overview', base], ['Findings', `${base}/findings`], ['Health', `${base}/health`], ['History', `${base}/history`], ['System map', `${base}/system-map`], ['Production', `${base}/production`], ['Reports', `${base}/reports`], ['Project settings', `${base}/settings`]] as const) {
      expect(screen.getByRole('link', { name: new RegExp(`^${label}`) })).toHaveAttribute('href', href);
    }
    expect(screen.getByRole('link', { name: 'Findings' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
    // workspace pages are one step away, not mixed in
    expect(screen.queryByRole('link', { name: 'Webhooks' })).not.toBeInTheDocument();
  });

  it("counts the project's open opportunities, asking for that project", async () => {
    render(<Sidebar />, { wrapper: ProjectsProvider });
    const link = screen.getByRole('link', { name: /^Opportunities/ });
    await waitFor(() => expect(within(link).getByLabelText('7 open opportunities')).toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([u]) => String(u) === `/api/v1/opportunities?status=open&limit=1&project=${PROJECT.slug}`)).toBe(true);
  });

  it('shows the workspace, and asks for no count, when the address names no project', async () => {
    goTo('/projects/no-such-project');
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(await screen.findByRole('link', { name: 'Webhooks' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'All projects' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/opportunities'))).toBe(false);
  });

  it('counts nothing for a project that was never analyzed: "0" would read as nothing to do', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url), [{ ...PROJECT, lastAnalysis: null, healthScore: null }]) ?? jsonResponse({ data: [], total: 0, limit: 1, offset: 0 })));
    render(<Sidebar />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(PROJECT.name)).toBeInTheDocument();
    expect(screen.queryByLabelText(/open opportunit/)).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/opportunities'))).toBe(false);
  });

  it('shows no badge when the count cannot be loaded', async () => {
    fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ error: 'Internal', message: 'boom' }, 500)));
    render(<Sidebar />, { wrapper: ProjectsProvider });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/opportunities'))).toBe(true));
    expect(screen.queryByLabelText(/open opportunities$/)).not.toBeInTheDocument();
  });
});

describe('a project\'s pages, grouped', () => {
  it('every page is in exactly one group, in the order of the job', async () => {
    const { PROJECT_NAV, projectNavFor } = await import('@/lib/navigation');
    const groups = projectNavFor('werhythm-production', 'WeRhythm');
    expect(groups.map((g) => g.label)).toEqual(['WeRhythm', 'Understand', 'Share and set up']);
    const hrefs = groups.flatMap((g) => g.items.map((i) => i.href.replace('/projects/werhythm-production', '')));
    expect([...hrefs].sort()).toEqual(PROJECT_NAV.map((i) => i.href).sort());
    expect(groups[0]!.items.map((i) => i.label)).toEqual(['Overview', 'Opportunities', 'Findings']);
  });
});
