/**
 * Schedules: every schedule reports on one project. The form takes the
 * project a project's settings sent (`?project=<slug>`), picks the only one
 * of a one-project workspace, otherwise asks, and says to add a project when
 * there is none. A schedule that exists is changed in the same form (every
 * format it writes shown, its project kept), and paused and resumed through
 * the same request. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SchedulingPage from '../../app/scheduling/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Project, ReportSchedule } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PROJECT, answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));
const OTHER: Project = { ...PROJECT, id: 'p2', name: 'Caime', slug: 'caime', repository: 'https://github.com/org/caime', branch: null };

let posted: Record<string, unknown> | null = null;
let changes: Array<{ id: string; body: Record<string, unknown> }> = [];
function serve(projects: Project[], schedules: ReportSchedule[] = []) {
  posted = null;
  changes = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/v1/schedules' && init?.method === 'POST') {
      posted = JSON.parse(String(init.body));
      return Promise.resolve(jsonResponse({ data: { id: 's1' } }, 201));
    }
    if (u.startsWith('/api/v1/schedules/') && init?.method === 'PUT') {
      const id = u.slice('/api/v1/schedules/'.length);
      changes.push({ id, body: JSON.parse(String(init.body)) });
      return Promise.resolve(jsonResponse({ data: schedules.find((x) => x.id === id) }));
    }
    if (u === '/api/v1/schedules') return Promise.resolve(jsonResponse({ data: schedules, total: schedules.length }));
    if (u.startsWith('/api/v1/schedules')) return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    return Promise.resolve(answerProjects(u, projects) ?? jsonResponse({ data: [], total: 0 }));
  });
}

function show() {
  return render(<SchedulingPage />, { wrapper: ProjectsProvider });
}

describe('a new schedule', () => {
  beforeEach(() => goTo('/scheduling'));

  it("opens with the project a project's settings sent, and names it in the request", async () => {
    serve([PROJECT, OTHER]);
    goTo(`/scheduling?project=${OTHER.slug}`);
    show();
    const select = await screen.findByLabelText('Project');
    await waitFor(() => expect(select).toHaveValue(OTHER.id));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Weekly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => expect(posted).toMatchObject({ name: 'Weekly', projectId: OTHER.id, reanalyze: true }));
  });

  it('offers the usual times by name, and an expression for any other', async () => {
    serve([PROJECT]);
    show();
    // the page's button, or the empty list's: both open the one form
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    const when = await screen.findByLabelText('When');
    expect(when).toHaveValue('0 6 * * 1-5');
    expect(screen.queryByLabelText(/^Cron expression/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Nightly' } });
    fireEvent.change(when, { target: { value: '0 6 * * *' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => expect(posted).toMatchObject({ name: 'Nightly', schedule: '0 6 * * *' }));
    // another time: the expression is typed (the form closed on creating the first)
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mornings' } });
    fireEvent.change(screen.getByLabelText('When'), { target: { value: 'custom' } });
    fireEvent.change(screen.getByLabelText(/^Cron expression/), { target: { value: '30 7 * * 1-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));
    await waitFor(() => expect(posted).toMatchObject({ schedule: '30 7 * * 1-5' }));
  });

  it('asks which project when there are several, and offers no "whichever" choice', async () => {
    serve([PROJECT, OTHER]);
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    const select = await screen.findByLabelText('Project');
    await screen.findByRole('option', { name: OTHER.name });
    expect(select).toHaveValue('');
    expect(select).toBeRequired();
    expect(screen.getByRole('option', { name: 'Choose a project' })).toBeDisabled();
    expect(screen.queryByRole('option', { name: /most recently/i })).not.toBeInTheDocument();
  });

  it('picks the only project of a one-project workspace', async () => {
    serve([PROJECT]);
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    await waitFor(() => expect(screen.getByLabelText('Project')).toHaveValue(PROJECT.id));
  });

  it('says to add a project first when there is none', async () => {
    serve([]);
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    expect(await screen.findByText(/A schedule reports on a project/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a project' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: 'Create schedule' })).not.toBeInTheDocument();
  });
});

describe('a schedule that exists', () => {
  beforeEach(() => goTo('/scheduling'));
  const WEEKLY: ReportSchedule = {
    id: 's-weekly', name: 'Weekly', schedule: '30 7 * * 1-5', timezone: 'UTC', formats: ['html', 'json'], projectId: OTHER.id, reanalyze: false,
    status: 'active', lastRunAt: null, nextRunAt: '2026-12-23T07:30:00.000Z', totalRuns: 4, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  };

  it('is changed in the form that made it: what it holds is shown, its project stays, and only what a change may set is sent', async () => {
    serve([PROJECT, OTHER], [WEEKLY]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule Weekly' }));
    // What it holds: its name, a time no preset names, both formats, re-analysis off
    expect(await screen.findByLabelText('Name')).toHaveValue('Weekly');
    expect(screen.getByLabelText('When')).toHaveValue('custom');
    expect(screen.getByLabelText(/Cron expression/)).toHaveValue('30 7 * * 1-5');
    expect(screen.getByRole('checkbox', { name: 'html' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'json' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'markdown' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Re-analyze first/ })).not.toBeChecked();
    // Its project is named, not offered for change
    expect(screen.getByText(OTHER.name)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Project' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Weekdays' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'json' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'markdown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    // Formats in the report's own order, whatever order they were ticked in
    expect(changes[0]).toEqual({ id: 's-weekly', body: { name: 'Weekdays', schedule: '30 7 * * 1-5', formats: ['markdown', 'html'], reanalyze: false } });
    // The form closes on the list again
    expect(await screen.findByRole('button', { name: 'Edit schedule Weekly' })).toBeInTheDocument();
  });

  it('is not saved without a format: a run writes one file of each', async () => {
    serve([PROJECT, OTHER], [WEEKLY]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit schedule Weekly' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'html' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'json' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose at least one format');
    expect(changes).toEqual([]);
  });

  it('is paused and resumed through the same request as any other change', async () => {
    serve([PROJECT, OTHER], [WEEKLY, { ...WEEKLY, id: 's-paused', name: 'Monthly', status: 'paused' }]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(changes).toEqual([{ id: 's-weekly', body: { status: 'paused' } }]));
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(changes.at(-1)).toEqual({ id: 's-paused', body: { status: 'active' } }));
  });

  it('opens an edit beside a new schedule without the two forms sharing an id', async () => {
    serve([PROJECT, OTHER], [WEEKLY]);
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: 'New schedule' }))[0]!);
    fireEvent.change(await screen.findByLabelText('When'), { target: { value: 'custom' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit schedule Weekly' }));
    await waitFor(() => expect(screen.getAllByLabelText(/Cron expression/)).toHaveLength(2));
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
