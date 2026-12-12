/**
 * Workspace pages that act on the server: a batch is chosen from the
 * projects, a webhook is deleted in two presses and says whether it is
 * signed, a comparison is between successful runs, and a failed load of the
 * projects is told as a failure (never as an empty workspace). Only fetch
 * (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BatchPage from '../../app/batch/page';
import WebhooksPage from '../../app/webhooks/page';
import Comparisons from '@/components/views/comparisons';
import ProjectLayout from '../../app/projects/[project]/layout';
import { ProjectsProvider } from '@/lib/projects-context';
import { navFor } from '@/lib/navigation';
import type { Project } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects, renderProjectPage } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));
const OTHER: Project = { ...PROJECT, id: 'p2', name: 'Caime', slug: 'caime', repository: 'https://github.com/org/caime', branch: null };

interface Call { url: string; method: string; body: unknown }
let calls: Call[] = [];
function serve(answer: (url: string, method: string) => Response | null | undefined, projects: Project[] = [PROJECT, OTHER]) {
  calls = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';
    calls.push({ url: u, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return Promise.resolve(answer(u, method) ?? answerProjects(u, projects) ?? jsonResponse({ data: [], total: 0 }));
  });
}

describe('a new batch', () => {
  beforeEach(() => goTo('/batch'));

  it('is chosen from the projects, and may add repositories that are not projects yet', async () => {
    serve((u, m) => (u === '/api/v1/batch/analyze' && m === 'POST' ? jsonResponse({ data: { batch_id: 'b1', status: 'pending', projects: [], created_at: 'x' } }, 202) : null));
    render(<BatchPage />, { wrapper: ProjectsProvider });
    const start = await screen.findByRole('button', { name: 'Start batch (0)' });
    expect(start).toBeDisabled();

    fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(OTHER.name) }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://github.com/org/new-service\n\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start batch (2)' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ projects: [OTHER.id, 'https://github.com/org/new-service'] }));
  });

  it('selects every project at once', async () => {
    serve(() => null);
    render(<BatchPage />, { wrapper: ProjectsProvider });
    fireEvent.click(await screen.findByRole('button', { name: 'Select all' }));
    expect(screen.getByRole('button', { name: 'Start batch (2)' })).toBeEnabled();
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Start batch (0)' })).toBeDisabled();
  });

  it('says so when the projects could not be loaded, and still takes repositories', async () => {
    serve((u) => (/^\/api\/v1\/projects/.test(u) ? jsonResponse({ error: 'Bad Gateway', message: 'The API server is not reachable.' }, 502) : null));
    render(<BatchPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText('Could not load the projects')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('HTTP 502');
    expect(screen.getByText('The API server is not reachable.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });
});

describe('webhooks', () => {
  const hook = { id: 'wh_1', url: 'https://hooks.example.com/a', events: ['analysis.complete'], active: true, signed: true, created_at: '2026-12-01T07:00:00.000Z', delivery_count: 3, failure_count: 0 };

  it('says whether deliveries are signed, and deletes in two presses', async () => {
    let deleted = false;
    serve((u, m) => {
      if (u === '/api/v1/webhooks/wh_1' && m === 'DELETE') { deleted = true; return jsonResponse({ data: { id: 'wh_1', deleted: true } }); }
      if (u === '/api/v1/webhooks') return jsonResponse({ data: deleted ? [] : [hook], total: deleted ? 0 : 1 });
      return null;
    });
    goTo('/webhooks');
    render(<WebhooksPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/active · signed · analysis\.complete · 3 deliveries/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: `Delete webhook ${hook.url}` }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(screen.getByText('Its events stop being delivered and its delivery log is removed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete webhook' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/webhooks/wh_1')).toBe(true));
    expect(await screen.findByText('No webhooks registered')).toBeInTheDocument();
  });

  it('is an admin page: it is not in a viewer\'s or an analyst\'s navigation', () => {
    const hrefs = (role: 'viewer' | 'analyst' | 'admin') => navFor(role).flatMap((s) => s.items.map((i) => i.href));
    expect(hrefs('admin')).toContain('/webhooks');
    expect(hrefs('analyst')).not.toContain('/webhooks');
    expect(hrefs('viewer')).not.toContain('/webhooks');
    expect(hrefs('viewer')).toContain('/notifications');
  });
});

describe('comparing runs', () => {
  const run = (id: string, startedAt: string, status: 'success' | 'error', findingCount: number) =>
    ({ id, startedAt, completedAt: startedAt, durationMs: 100, findingCount, opportunityCount: Math.ceil(findingCount / 4), includeReasoning: false, status, error: status === 'error' ? 'clone failed' : null });
  const RUNS = [
    run('r4', '2026-12-04T07:00:00.000Z', 'error', 0),
    run('r3', '2026-12-03T07:00:00.000Z', 'success', 71),
    run('r2', '2026-12-02T07:00:00.000Z', 'error', 0),
    run('r1', '2026-12-01T07:00:00.000Z', 'success', 75),
  ];

  it('offers only successful runs as baselines, and compares with the one chosen by its ID', async () => {
    serve((u) => {
      if (u.startsWith('/api/v1/analysis/history')) return jsonResponse({ data: RUNS, total: RUNS.length });
      if (u.startsWith('/api/v1/analysis/compare')) {
        return jsonResponse({ data: {
          comparison: { finding_delta: -4, opportunity_delta: -1, summary: 'Findings 75 → 71 (-4), opportunities 19 → 18 (-1).' }, is_first_run: false,
          current: { run_id: 'r3', finding_count: 71, opportunity_count: 18, analyzed_at: RUNS[1]!.startedAt },
          baseline: { run_id: 'r1', finding_count: 75, opportunity_count: 19, analyzed_at: RUNS[3]!.startedAt },
        } });
      }
      return null;
    }, [PROJECT]);
    renderProjectPage(<Comparisons />, '/history');
    const baseline = await screen.findByLabelText('Baseline');
    // One baseline: the earlier successful run. Neither failed run, nor the latest successful one itself.
    expect(within(baseline).getAllByRole('option')).toHaveLength(1);
    expect(within(baseline).getByRole('option').textContent).toContain('75 findings');
    expect(await screen.findByText('75 → 71')).toBeInTheDocument();
    expect(screen.getByText('-4')).toBeInTheDocument();
    expect(screen.getByText('19 → 18')).toBeInTheDocument();
    expect(calls.find((c) => c.url.startsWith('/api/v1/analysis/compare'))!.url).toContain('baseline=r1');
    // The text no longer sends people to pick "a baseline of the same project": the history is this project's
    expect(screen.queryByText(/every project analyzed on this server/)).not.toBeInTheDocument();
  });

  it('says so when only one analysis succeeded, whatever failed around it', async () => {
    serve((u) => (u.startsWith('/api/v1/analysis/history') ? jsonResponse({ data: RUNS.slice(0, 2), total: 2 }) : null), [PROJECT]);
    renderProjectPage(<Comparisons />, '/history');
    expect(await screen.findByText('Only one successful analysis so far')).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/v1/analysis/compare'))).toBe(false);
  });
});

describe('a project page when the projects could not be loaded', () => {
  it('shows the failure with a way to try again, not "No project"', async () => {
    let fail = true;
    serve((u) => (/^\/api\/v1\/projects/.test(u) && fail ? jsonResponse({ error: 'Bad Gateway', message: 'The API server is not reachable.' }, 502) : null), [PROJECT]);
    goTo(`/projects/${PROJECT.slug}`);
    render(
      <ProjectsProvider>
        <ProjectLayout>
          <p>the project&apos;s page</p>
        </ProjectLayout>
      </ProjectsProvider>,
    );
    expect(await screen.findByText('Could not load the projects')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('HTTP 502');
    expect(screen.queryByText(/No project/)).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText("the project's page")).toBeInTheDocument();
  });
});
