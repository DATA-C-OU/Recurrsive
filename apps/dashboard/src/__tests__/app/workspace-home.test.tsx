/**
 * The workspace's pages speak for the workspace, not for a project chosen
 * behind the person's back: the home shows what is being analyzed (named)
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
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));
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

  it('names the analysis that runs and who waits, from the queue, and asks no project for its status', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: { projectId: OTHER.id, name: OTHER.name, trigger: 'push' }, queued: 1, waiting: [{ projectId: PROJECT.id, name: PROJECT.name }] } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/Analyzing Caime\./)).toHaveTextContent(`Analyzing ${OTHER.name}. 1 more waits its turn: ${PROJECT.name}. One analysis runs at a time.`);
    expect(urls.some((u) => u.startsWith('/api/v1/analysis/status'))).toBe(false);
    expect(screen.queryByText(/Last analysis failed/)).not.toBeInTheDocument();
    // Each project says its own part, and only those two cannot be asked for again
    const places = screen.getAllByTestId('project-in-line').map((p) => p.textContent);
    expect(places.sort()).toEqual(['Being analyzed now.', 'Waits its turn to be analyzed. 1 analysis runs before it.']);
  });

  it('writes a project\'s address whole, to wrap after a slash: cut where the row ended, it lost the repository\'s own name', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: null, queued: 0, waiting: [] } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    const addresses = await screen.findAllByTestId('project-repository');
    const other = addresses.find((a) => a.textContent?.includes(OTHER.repository))!;
    expect(other).toHaveTextContent('https://github.com/org/caime');
    expect(other.className).not.toMatch(/\btruncate\b/);
    // a place to break after "https://", after the host and after the owner
    expect([...other.querySelectorAll('wbr')].map((b) => b.previousSibling?.textContent)).toEqual(['https://', 'github.com/', 'org/']);
  });

  it('lets a project be asked for while another is analyzed: only the one running or waiting is held', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: { projectId: OTHER.id, name: OTHER.name, trigger: 'manual' }, queued: 0, waiting: [] } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    await screen.findByText(/Analyzing Caime\./);
    const buttons = screen.getAllByRole('button', { name: 'Analyze' }) as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled).sort()).toEqual([false, true]);
  });

  it('shows nothing about analyses when none runs', async () => {
    serve({ '/api/v1/analysis/queue': { data: { running: null, queued: 0, waiting: [] } } });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    await screen.findByRole('link', { name: `Open ${OTHER.name}` });
    await waitFor(() => expect(urls).toContain('/api/v1/analysis/queue'));
    expect(screen.queryByText(/Analyzing|Last analysis failed/)).not.toBeInTheDocument();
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
