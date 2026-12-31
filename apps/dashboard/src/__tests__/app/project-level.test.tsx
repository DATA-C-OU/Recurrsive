/**
 * The project level: the project comes from the address (every request
 * names it), a link by id shows the slug, an unknown project says so, tabs
 * are links, and deleting the project takes typing its name. Only fetch (the
 * network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ProjectLayout from '../../app/projects/[project]/layout';
import ProjectSettingsPage from '../../app/projects/[project]/settings/page';
import ProjectHistoryPage from '../../app/projects/[project]/history/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Role } from '../../lib/auth-context';
import type { Project } from '../../lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo, nav } from '../navigation';
import { PROJECT, answerProjects, renderProjectPage } from '../project-page';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'admin' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

/** The workspace's settings as the server gives them: the parts a project's settings read. */
const CONFIG = { data: { reasoning: { configured: true, provider: 'anthropic', enabled_by_default: false }, vulnerabilities: { source: 'osv.dev', lookup_by_default: true }, current: { kept: true, looks_every_minutes: 15 } } };

function serve(extra: (url: string, init?: RequestInit) => Response | null = () => null) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    Promise.resolve(extra(String(url), init) ?? answerProjects(String(url)) ?? (String(url).startsWith('/api/v1/config') ? jsonResponse(CONFIG) : jsonResponse({ data: [], total: 0 }))),
  );
}

function Probe() {
  return <p>project page</p>;
}

describe('the project layout', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
    serve();
  });

  it('says when the address names no project, with the way to all projects', async () => {
    goTo('/projects/gone');
    render(<ProjectLayout><Probe /></ProjectLayout>, { wrapper: ProjectsProvider });
    expect(await screen.findByText('No project “gone”')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all projects' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('project page')).not.toBeInTheDocument();
  });

  it('shows a link by id under the project slug, keeping the page and its query', async () => {
    goTo(`/projects/${PROJECT.id}/findings`);
    window.history.replaceState(null, '', '/?severity=high');
    render(<ProjectLayout><Probe /></ProjectLayout>, { wrapper: ProjectsProvider });
    await screen.findByText('project page');
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/projects/${PROJECT.slug}/findings?severity=high`));
    window.history.replaceState(null, '', '/');
  });
});

describe('tabs', () => {
  beforeEach(() => serve());

  it('are links: the current one is marked, the first has no parameter', async () => {
    renderProjectPage(<ProjectHistoryPage />, '/history');
    const tabs = await screen.findByRole('navigation', { name: 'History views' });
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/history`);
    expect(screen.getByRole('link', { name: 'Analyses' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/history?tab=analyses`);
    expect(tabs).toBeInTheDocument();
    // one header for the page: the tab's own view adds none
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('project settings', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
  });

  it('deletes the project only when the form holds its name, whatever sends it, then returns to all projects', async () => {
    let deleted = false;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      return null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const button = await screen.findByRole('button', { name: 'Delete project' });
    const field = screen.getByLabelText<HTMLInputElement>(/to confirm/);
    // Nothing typed: the browser answers at the field
    fireEvent.click(button);
    expect(field.validity.valueMissing).toBe(true);
    // Another name: the form says what it waits for, pressed or sent without its button
    fireEvent.change(field, { target: { value: 'another-project' } });
    fireEvent.click(button);
    expect(await screen.findByText(`Type ${PROJECT.slug} exactly as it is written to delete this project.`)).toBeInTheDocument();
    fireEvent.submit(screen.getByRole('form', { name: 'Delete this project' }));
    expect(deleted).toBe(false);
    // Its own name, put there without a word to the page
    field.value = PROJECT.slug;
    fireEvent.click(button);
    await waitFor(() => expect(deleted).toBe(true));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/'));
  });

  it('renames the project and says what it is for, for an analyst; a viewer reads them', async () => {
    let sent: unknown;
    serve((url, init) => {
      if (!url.startsWith(`/api/v1/projects/${PROJECT.id}`) || init?.method !== 'PUT') return null;
      sent = JSON.parse(String(init.body));
      return jsonResponse({ data: { ...PROJECT, ...(sent as object) } });
    });
    auth.user = { userId: 'u1', username: 'ada', role: 'analyst' };
    const { unmount } = renderProjectPage(<ProjectSettingsPage />, '/settings');
    const name = await screen.findByLabelText('Name');
    expect(name).toHaveValue(PROJECT.name);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.change(name, { target: { value: ' WeRhythm ' } });
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: 'The runtime' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual({ name: 'WeRhythm', description: 'The runtime' }));
    unmount();
    auth.user = { userId: 'u2', username: 'eve', role: 'viewer' };
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    expect(await screen.findByLabelText('Name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('lists the schedules that name this project, and offers a new one for it', async () => {
    serve((url) =>
      url.startsWith('/api/v1/schedules')
        ? jsonResponse({ data: [
          { id: 's1', name: 'Weekly', description: '', schedule: '0 6 * * 1', timezone: 'UTC', formats: ['html'], analyzers: [], includeExecutiveSummary: false, projectId: PROJECT.id, reanalyze: true, status: 'active', lastRunAt: null, nextRunAt: '2026-12-07T06:00:00.000Z', totalRuns: 0, createdAt: '', updatedAt: '' },
          { id: 's2', name: 'Other project', description: '', schedule: '0 7 * * 1', timezone: 'UTC', formats: ['html'], analyzers: [], includeExecutiveSummary: false, projectId: 'p9', reanalyze: true, status: 'active', lastRunAt: null, nextRunAt: null, totalRuns: 0, createdAt: '', updatedAt: '' },
        ], total: 2 })
        : null,
    );
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    expect(await screen.findByText(/Weekly/)).toBeInTheDocument();
    expect(screen.queryByText(/Other project/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New schedule for this project/ })).toHaveAttribute('href', `/scheduling?project=${PROJECT.slug}`);
  });

  it('follows the repository to a new address when the server accepts it, and says what the server said when it does not', async () => {
    const asked: string[] = [];
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'PUT') {
        const { repository } = JSON.parse(String(init.body)) as { repository: string };
        asked.push(repository);
        return repository.includes('another')
          ? jsonResponse({ error: 'Conflict', message: 'This project has analyses of its repository. Its address can change to where the same repository now lives.', code: 'REPOSITORY_ANALYSED' }, 409)
          : jsonResponse({ data: { ...PROJECT, repository } });
      }
      return null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const button = await screen.findByRole('button', { name: 'Change address' });
    const field = screen.getByLabelText<HTMLInputElement>(/renamed or moved/);
    // Nothing written: the browser answers at the field. The address it has already: the form says so. Neither asks the server
    fireEvent.click(button);
    expect(field.validity.valueMissing).toBe(true);
    fireEvent.change(field, { target: { value: PROJECT.repository } });
    fireEvent.click(button);
    expect(await screen.findByText('That is the address it is read from already.')).toBeInTheDocument();
    expect(asked).toEqual([]);

    fireEvent.change(field, { target: { value: 'https://github.com/another/thing.git' } });
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('where the same repository now lives');

    fireEvent.change(field, { target: { value: ' https://github.com/new-owner/app.git ' } });
    fireEvent.click(button);
    const said = await screen.findByText(/This project now reads/);
    expect(said).toHaveAttribute('role', 'status');
    expect(said).toHaveTextContent('This project now reads https://github.com/new-owner/app.git. Everything recorded about it is kept.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(asked).toEqual(['https://github.com/another/thing.git', 'https://github.com/new-owner/app.git']);
  });

  it('offers the address change to admins only', async () => {
    auth.user = { userId: 'u2', username: 'ana', role: 'analyst' };
    serve();
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    await screen.findByRole('heading', { name: 'Repository' });
    expect(screen.queryByRole('button', { name: 'Change address' })).not.toBeInTheDocument();
  });

  it('shows no danger zone to analysts', async () => {
    auth.user = { userId: 'u2', username: 'ana', role: 'analyst' };
    serve();
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    await screen.findByRole('heading', { name: 'Repository' });
    expect(screen.queryByRole('button', { name: 'Delete project' })).not.toBeInTheDocument();
  });

  it('keeps a project from the lookup of known vulnerabilities when an admin says never, and says the order', async () => {
    let sent: unknown;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'PUT') {
        sent = JSON.parse(String(init.body));
        return jsonResponse({ data: { ...PROJECT, lookupVulnerabilities: false } });
      }
      return null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const select = await screen.findByLabelText('Known vulnerabilities for this project');
    expect(select).toHaveValue('follow');
    expect(await screen.findByText(/The workspace's setting is on\./)).toBeInTheDocument();
    expect(select.closest('section')).toHaveTextContent(/This project's choice wins; when it follows, the repository's own configuration/);
    fireEvent.change(select, { target: { value: 'no' } });
    await waitFor(() => expect(sent).toEqual({ lookupVulnerabilities: false }));
  });

  it('says what the server saw when it last looked, and lets an analyst leave the project to whoever asks', async () => {
    auth.user = { userId: 'u2', username: 'ana', role: 'analyst' };
    let shown: Partial<Project> = { staysCurrent: true, look: { at: new Date(Date.now() - 4 * 60_000).toISOString(), found: 'current', why: null, says: 'Its code is as it was analyzed.' } };
    let sent: unknown;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'PUT') {
        sent = JSON.parse(String(init.body));
        shown = { keepCurrent: false, staysCurrent: false, look: null };
        return jsonResponse({ data: { ...PROJECT, ...shown } });
      }
      return /^\/api\/v1\/projects(\?|$)/.test(url) ? jsonResponse({ data: [{ ...PROJECT, ...shown }], total: 1 }) : null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    expect(await screen.findByTestId('look')).toHaveTextContent('Its code is as it was analyzed. Looked at 4 min ago.');
    const select = screen.getByLabelText('This project');
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Follow the workspace (on)' })).toBeInTheDocument());
    fireEvent.change(select, { target: { value: 'no' } });
    await waitFor(() => expect(screen.getByTestId('look')).toHaveTextContent('It does not look at this project: a person, a schedule or a push asks for its analyses.'));
    expect(sent).toEqual({ keepCurrent: false });
  });

  it('keeps a project from every model when an admin says so', async () => {
    let sent: unknown;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'PUT') {
        sent = JSON.parse(String(init.body));
        return jsonResponse({ data: { ...PROJECT, modelReads: false } });
      }
      return null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const read = await screen.findByRole('checkbox', { name: /Let the language model read this project/ });
    expect(read).toBeChecked();
    fireEvent.click(read);
    await waitFor(() => expect(sent).toEqual({ modelReads: false }));
  });

  it('explains a project\'s analyses as an admin chooses for it, or as the workspace has it; not one no model may read', async () => {
    let sent: unknown;
    let project = PROJECT;
    serve((url, init) => {
      if (url.startsWith(`/api/v1/projects/${PROJECT.id}`) && init?.method === 'PUT') {
        sent = JSON.parse(String(init.body));
        project = { ...project, ...(sent as object) };
        return jsonResponse({ data: project });
      }
      return url.startsWith('/api/v1/projects?') ? jsonResponse({ data: [project], total: 1, limit: 500, offset: 0 }) : null;
    });
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    const select = await screen.findByLabelText('Explanations of its analyses');
    expect(select).toHaveValue('follow');
    fireEvent.change(select, { target: { value: 'no' } });
    await waitFor(() => expect(sent).toEqual({ explained: false }));
    await waitFor(() => expect(select).toHaveValue('no'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Let the language model read this project/ }));
    await waitFor(() => expect(select).toBeDisabled());
  });

  it('shows what is sent outside to someone who is not an admin, without letting them change it', async () => {
    auth.user = { userId: 'u2', username: 'ana', role: 'analyst' };
    serve();
    renderProjectPage(<ProjectSettingsPage />, '/settings');
    expect(await screen.findByLabelText('Known vulnerabilities for this project')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Let the language model read this project/ })).toBeDisabled();
    expect(screen.getByText('Only an admin changes these.')).toBeInTheDocument();
  });
});
