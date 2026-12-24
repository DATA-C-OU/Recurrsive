/**
 * A page of a project that has nothing to show before the first analysis
 * offers that analysis where the reader is, to whoever may run it; says so
 * while it runs or waits; and tells anyone else who runs it. Only fetch is
 * replaced.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Page } from '@/components/page';
import { NoAnalysisState } from '@/components/data-state';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

const role = vi.hoisted(() => ({ is: 'analyst' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: role.is }, loading: false }) }));

const idle = { phase: 'idle', progress: 0, message: '', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, waiting: null, running: null, queued: 0 };
let status: Record<string, unknown> = idle;
let asked: string[] = [];

beforeEach(() => {
  role.is = 'analyst';
  status = idle;
  asked = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: status }));
    if (u.startsWith('/api/v1/analyze') && init?.method === 'POST') {
      asked.push(u);
      status = { ...idle, waiting: { ahead: 1 }, running: { projectId: 'other', name: 'another project', trigger: 'manual' }, queued: 1 };
      return Promise.resolve(jsonResponse({ message: 'Analysis queued: 1 analysis runs before it.', project: { id: PROJECT.id, name: PROJECT.name, slug: PROJECT.slug }, status }, 202));
    }
    return Promise.resolve(answerProjects(u, [{ ...PROJECT, lastAnalysis: null, healthScore: null }]) ?? jsonResponse({ data: [], total: 0 }));
  });
});

/** A page as the app's are made: several parts, each of which would say for itself that there is no analysis. */
const page = (sub = '/findings') => renderProjectPage(
  <Page title="A page">
    <NoAnalysisState what="its summary" />
    <label>Severity <select><option>All</option></select></label>
    <NoAnalysisState what="its list" />
  </Page>,
  sub,
);

describe('a page of a project that was never analyzed', () => {
  it('says so once, with nothing of the page around it, and offers the analysis there', async () => {
    page();
    expect(await screen.findByText('This page shows what an analysis of the project found.')).toBeInTheDocument();
    expect(screen.getAllByText('Not analyzed yet')).toHaveLength(1);
    expect(screen.queryByLabelText('Severity')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));
    // It waits its turn: the page it was asked from says so, and no longer offers it
    expect(await screen.findByTestId('analysis-waiting')).toHaveTextContent('Waiting for its turn to be analyzed, behind another project. 1 analysis runs before it; one analysis runs at a time.');
    expect(asked).toEqual([`/api/v1/analyze?project=${PROJECT.id}`]);
    await waitFor(() => expect(screen.getByText(/Its first analysis has been asked for: it appears here once it has run\./)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Analyze' })).toBeNull();
  });

  it('tells whoever may not analyze who does', async () => {
    role.is = 'viewer';
    page();
    expect(await screen.findByText('This page shows what an analysis of the project found. An analyst or admin runs its first analysis.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Analyze' })).toBeNull();
  });

  it('says that the analysis failed, where one did, and offers the next', async () => {
    status = { ...idle, phase: 'error', message: 'Analysis failed: the repository has no branch "main"', error: 'the repository has no branch "main"' };
    page('/health');
    expect(await screen.findByText('No successful analysis yet')).toBeInTheDocument();
    expect(screen.getByText('This page shows what an analysis of the project found. The last one failed, and why is said above.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('the repository has no branch "main"');
    expect(screen.getByRole('button', { name: 'Analyze again' })).toBeEnabled();
  });

  it.each(['', '/production', '/settings'])('leaves a page that stands without an analysis as it is: %s', async (sub) => {
    page(sub);
    // Its own parts are its own to say
    expect(await screen.findByLabelText('Severity')).toBeInTheDocument();
    expect(screen.queryByText('This page shows what an analysis of the project found.')).toBeNull();
  });
});

describe('the Overview of a project that was never analyzed', () => {
  it('says what an analysis does and offers the first one there, once', async () => {
    const { default: Overview } = await import('../../app/projects/[project]/page');
    renderProjectPage(<Overview />);
    expect(await screen.findByText('An analysis reads the repository and changes nothing in it. What to do first, the findings behind it and the health index then stand here.')).toBeInTheDocument();
    // One button on the screen, in the place that says what it is for
    expect(screen.getAllByRole('button', { name: 'Analyze' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));
    expect(await screen.findByTestId('analysis-waiting')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Its first analysis has been asked for. This page shows what it found once it has run.')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Analyze' })).toBeNull();
  });
});
