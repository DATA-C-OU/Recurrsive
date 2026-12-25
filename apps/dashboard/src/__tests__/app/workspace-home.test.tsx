/**
 * The workspace's pages speak for the workspace, not for a project chosen
 * behind the person's back: the home shows what is being analyzed (named)
 * from the queue, never one project's "last analysis failed"; the API
 * server's status is in Workspace settings, not on a project's Health page.
 * Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
    await screen.findByRole('link', { name: OTHER.name });
    await waitFor(() => expect(urls).toContain('/api/v1/analysis/queue'));
    expect(screen.queryByText(/Analyzing|Last analysis failed/)).not.toBeInTheDocument();
  });
});

describe('which project needs someone', () => {
  beforeEach(() => goTo('/'));
  const idle = { '/api/v1/analysis/queue': { data: { running: null, queued: 0, waiting: [] } } };
  const failing: Project = {
    ...OTHER,
    standing: {
      gate: { verdict: 'fail', summary: '3 open opportunities fail the gate.', not_judged: [] }, asked: '1 came back, 2 to clear for the gate', summary: 'Fails the gate: 1 came back, 2 to clear for the gate', open: 3,
      asks: [{ key: 'came_back', title: 'Came back', count: 1 }, { key: 'fails_gate', title: 'Fails the gate', count: 2 }],
      next: { id: 'o 1', title: 'SQL built from request input', severity: 'high', action: 'decide' },
    },
  };
  const passing: Project = { ...PROJECT, standing: { gate: { verdict: 'pass', summary: 'No open opportunity fails the gate.', not_judged: [] }, asks: [], asked: 'nothing to do', summary: 'Passes the gate: nothing to do', open: 0, next: null } };

  function show(projects: Project[]) {
    serve(idle);
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url), projects) ?? answer(url)));
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
  }

  it('says of each whether it passes, what it asks and what to do next, in the order the server gives', async () => {
    show([failing, { ...PROJECT, id: 'p3', name: 'New', slug: 'new', standing: null, lastAnalysis: null, healthScore: null }, passing]);
    const rows = within(await screen.findByRole('list', { name: 'Projects' })).getAllByRole('listitem');
    expect(rows.map((r) => within(r).getAllByRole('link')[0]!.textContent)).toEqual([failing.name, 'New', passing.name]);
    expect(rows[0]).toHaveTextContent('Gate fails');
    expect(rows.map((r) => within(r).getByTestId('project-asks').textContent)).toEqual(['1 came back, 2 to clear for the gate', 'Not analyzed yet', 'nothing to do']);
    // The next thing opens itself, not the project
    expect(within(rows[0]!).getByRole('link', { name: 'SQL built from request input' })).toHaveAttribute('href', '/projects/caime/opportunities/o%201');
    expect(within(rows[2]!).queryByTestId('project-next')).not.toBeInTheDocument();
    expect(screen.getByTestId('projects-in-all')).toHaveTextContent('1 of 3 projects fails its gate; 3 opportunities ask for a decision, a fix or an analysis in all.');
  });

  it('says so when nothing needs anyone, and counts nothing over one project', async () => {
    show([passing, { ...passing, id: 'p4', name: 'Fourth', slug: 'fourth' }]);
    expect(await screen.findByTestId('projects-in-all')).toHaveTextContent('Every analyzed project passes its gate; none asks anything of you.');
    cleanup();
    show([passing]);
    await screen.findByRole('link', { name: passing.name });
    expect(screen.queryByTestId('projects-in-all')).not.toBeInTheDocument();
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

describe("a project's health", () => {
  const score = { data: { overall_health: 83, dimensions: { security: 97 }, finding_count: 2, opportunity_count: 1, analyzed_at: '2026-12-23T11:49:00', formula: null, coverage: null } };
  const point = (timestamp: string, value: number, same_scale?: boolean) => ({ timestamp, score: value, complete: true, ...(same_scale === undefined ? {} : { same_scale }) });
  const shown = async (points: unknown[]) => {
    cleanup();
    goTo(`/projects/${PROJECT.slug}/health`);
    serve({ '/api/v1/health-score/history': { data: points }, '/api/v1/health-score': score });
    render(<HealthView />, { wrapper: ProjectsProvider });
    await screen.findByText(/2 findings/);
    return screen.findByRole('link', { name: 'How it moved' }).then((link) => link.closest('p')!);
  };

  it('says where it was at the analysis before, and leaves how it moved to History', async () => {
    const said = await shown([point('2026-12-01T10:00:00', 60), point('2026-12-21T13:48:00', 81), point('2026-12-23T11:49:00', 83)]);
    expect(said).toHaveTextContent('81 at the analysis before, on 21 Dec 2026. How it moved');
    expect(within(said).getByRole('link')).toHaveAttribute('href', `/projects/${PROJECT.slug}/history`);
    expect(await shown([point('2026-12-21T13:48:00', 83), point('2026-12-23T11:49:00', 83)])).toHaveTextContent('The same at the analysis before, on 21 Dec 2026.');
    expect((await shown([point('2026-12-21T13:48:00', 40, false), point('2026-12-23T11:49:00', 83)])).textContent).toBe('How it moved');
  });
});

