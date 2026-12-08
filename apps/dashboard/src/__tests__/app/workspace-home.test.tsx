/**
 * The workspace's pages speak for the workspace, not for a project chosen
 * behind the person's back: the home shows what is being analysed (named)
 * from the queue, never one project's "last analysis failed"; the API
 * server's status is in Workspace settings, not on a project's Health page.
 * Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import ProjectsPage from '../../app/page';
import SettingsPage from '../../app/settings/page';
import HealthView from '../../components/views/health';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Project } from '@/lib/api';
import { jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));
const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
const OTHER: Project = { ...PROJECT, id: 'p2', name: 'Caime', slug: 'caime', repository: 'https://github.com/org/caime', branch: null };

let urls: string[] = [];
function serve(answers: Record<string, unknown>) {
  urls = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    urls.push(u);
    const projects = answerProjects(u, [PROJECT, OTHER]);
    if (projects) return Promise.resolve(projects);
    const key = Object.keys(answers).find((k) => u.startsWith(k));
    if (key && answers[key] === null) return Promise.resolve(jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
    return Promise.resolve(key ? jsonResponse(answers[key]) : jsonResponse({ data: [], total: 0 }));
  });
}

describe('the workspace home', () => {
  beforeEach(() => goTo('/'));

  it('names the analysis that runs, from the queue, and asks no project for its status', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: { projectId: 'p2', name: 'Caime', trigger: 'push' }, queued: 1 } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/Analysing Caime \(1 more queued\)/)).toBeInTheDocument();
    expect(urls.some((u) => u.startsWith('/api/v1/analysis/status'))).toBe(false);
    expect(screen.queryByText(/Last analysis failed/)).not.toBeInTheDocument();
  });

  it('shows nothing about analyses when none runs', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: null, queued: 0 } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    await screen.findByRole('link', { name: `Open ${OTHER.name}` });
    await waitFor(() => expect(urls).toContain('/api/v1/analysis/queue'));
    expect(screen.queryByText(/Analysing|Last analysis failed/)).not.toBeInTheDocument();
  });
});

describe("the API server's status", () => {
  const server = { status: 'ok', timestamp: '2026-12-06T00:00:00.000Z', uptime: 7200, version: '0.5.7', process: { rss: 104857600 }, system: { node_version: 'v22.0.0' } };

  it('is in Workspace settings', async () => {
    goTo('/settings');
    serve({ '/api/v1/health/detailed': server, '/api/v1/config': null }); // the configuration is not what this checks
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByRole('heading', { name: 'API server' })).toBeInTheDocument();
    expect(await screen.findByText('2h 0m')).toBeInTheDocument();
  });

  it("is not on a project's Health page", async () => {
    goTo(`/projects/${PROJECT.slug}/health`);
    serve({ '/api/v1/health/detailed': server, '/api/v1/health-score': null }); // the project's health is not what this checks
    render(<HealthView />, { wrapper: ProjectsProvider });
    await waitFor(() => expect(urls.some((u) => u.startsWith('/api/v1/health-score'))).toBe(true));
    expect(screen.queryByRole('heading', { name: 'API server' })).not.toBeInTheDocument();
    expect(urls.some((u) => u.startsWith('/api/v1/health/detailed'))).toBe(false);
  });
});
