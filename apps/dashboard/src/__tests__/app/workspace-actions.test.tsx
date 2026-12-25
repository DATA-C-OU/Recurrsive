/**
 * Workspace pages that act on the server: repositories are added to the
 * projects, a webhook is deleted in two presses and says whether it is
 * signed, a comparison is between successful runs, and a failed load of the
 * projects is told as a failure (never as an empty workspace). Only fetch
 * (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ProjectsPage from '../../app/page';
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
    const idle = u === '/api/v1/analysis/queue' ? jsonResponse({ data: { running: null, queued: 0, waiting: [] } }) : null;
    return Promise.resolve(answer(u, method) ?? answerProjects(u, projects) ?? idle ?? jsonResponse({ data: [], total: 0 }));
  });
}

describe('adding projects', () => {
  beforeEach(() => goTo('/'));
  const started = (slug: string) => jsonResponse({ message: 'Analysis started', project: { id: slug, slug, name: slug }, status: { phase: 'collecting' } }, 202);
  const asked = () => calls.filter((c) => c.method === 'POST').map((c) => c.body);

  it('analyzes each address pasted; one that is refused stays with the reason', async () => {
    serve((u, m) => {
      if (u !== '/api/v1/analyze' || m !== 'POST') return null;
      return JSON.stringify(calls.at(-1)?.body).includes('gone') ? jsonResponse({ error: 'Unprocessable', message: 'The repository was not found.', code: 'CLONE_FAILED' }, 422) : started('new');
    });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    fireEvent.click(await screen.findByRole('button', { name: 'Add projects' }));
    const box = screen.getByLabelText(/Repository: its git URL/);
    fireEvent.change(box, { target: { value: 'https://github.com/org/one\n\nhttps://github.com/org/gone\n/srv/app\nhttps://github.com/org/one\n' } });
    // A branch is one repository's; several are analyzed on their own
    expect(screen.queryByLabelText(/^Branch/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Analyze 3 repositories' }));
    await waitFor(() => expect(asked()).toEqual([{ gitUrl: 'https://github.com/org/one' }, { gitUrl: 'https://github.com/org/gone' }, { path: '/srv/app' }]));
    expect(await screen.findByRole('alert')).toHaveTextContent('https://github.com/org/gone: The repository was not found.');
    expect(screen.getByLabelText(/Repository: its git URL/)).toHaveValue('https://github.com/org/gone');
  });

  it('takes the branch of one, and Enter for the button', async () => {
    serve((u, m) => (u === '/api/v1/analyze' && m === 'POST' ? jsonResponse({ error: 'Unprocessable', message: 'It has no branch "next".', code: 'CLONE_FAILED' }, 422) : null));
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    fireEvent.click(await screen.findByRole('button', { name: 'Add projects' }));
    const box = screen.getByLabelText(/Repository: its git URL/);
    fireEvent.change(box, { target: { value: 'https://github.com/org/one' } });
    fireEvent.change(screen.getByLabelText(/^Branch/), { target: { value: 'next' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(asked()).toEqual([]);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('It has no branch "next".');
    expect(asked()).toEqual([{ gitUrl: 'https://github.com/org/one', branch: 'next' }]);
    expect(box).toHaveValue('https://github.com/org/one');
  });
});

describe('projects another version analyzed', () => {
  it('are analyzed again together; one that is refused is said, and keeps no other back', async () => {
    goTo('/');
    serve((u, m) => {
      if (/^\/api\/v1\/projects(\?|$)/.test(u)) return answerProjects(u, [{ ...PROJECT, engineChanged: true }, { ...OTHER, engineChanged: true, lastFailure: { at: '2026-12-20T07:00:00.000Z', error: 'The repository could not be fetched.' } }]);
      if (!u.startsWith('/api/v1/analyze?') || m !== 'POST') return null;
      return u.includes(PROJECT.id)
        ? jsonResponse({ error: 'Conflict', message: 'It is being analyzed now.', code: 'ANALYSIS_RUNNING' }, 409)
        : jsonResponse({ message: 'Analysis queued', project: { id: 'x', slug: 'x', name: 'x' }, status: { phase: 'idle' } }, 202);
    });
    render(<ProjectsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText('2 projects were analyzed by a different version of Recurrsive')).toBeInTheDocument();
    // A row says that its latest analysis failed, and why
    expect(screen.getAllByTestId('project-failure').map((f) => f.textContent)).toEqual([expect.stringMatching(/^The latest analysis failed .+: The repository could not be fetched\.$/)]);
    fireEvent.click(screen.getByRole('button', { name: 'Analyze all 2 again' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([`/api/v1/analyze?project=${PROJECT.id}`, `/api/v1/analyze?project=${OTHER.id}`]));
    expect(await screen.findByRole('alert')).toHaveTextContent(`Not asked for: ${PROJECT.name}: It is being analyzed now.`);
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
