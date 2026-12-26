/**
 * A project whose latest analysis was made by another version of the engine says so on every
 * one of its pages, in the place every page shares. Only fetch is replaced.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Page } from '@/components/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';
import type { Project } from '../../lib/api';

const role = vi.hoisted(() => ({ is: 'analyst' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: role.is }, loading: false }) }));

const idle = { phase: 'complete', progress: 100, message: 'Analysis complete', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, waiting: null, running: null, queued: 0 };
let status: Record<string, unknown> = idle;
let asked: string[] = [];

function withProject(engineChanged: boolean, more: Partial<Project> = {}) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: status }));
    if (u.startsWith('/api/v1/analyze') && init?.method === 'POST') {
      asked.push(u);
      status = { ...idle, phase: 'collecting', progress: 0, message: 'Fetching the repository…' };
      return Promise.resolve(jsonResponse({ message: 'Analysis started', project: { id: PROJECT.id, name: PROJECT.name, slug: PROJECT.slug }, status }, 202));
    }
    return Promise.resolve(answerProjects(u, [{ ...PROJECT, engineChanged, ...more }]) ?? jsonResponse({ data: [], total: 0 }));
  });
}

beforeEach(() => {
  role.is = 'analyst';
  status = idle;
  asked = [];
});

describe('results made by another version of the engine', () => {
  it('are said to be, on a page of the project, with what to do about it right there', async () => {
    withProject(true);
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    const notice = await screen.findByTestId('engine-changed');
    expect(notice).toHaveTextContent(/^This project was analyzed by a different version of Recurrsive\.\s*What is shown is what that version found: analyze it again to see what this one finds\.\s*Analyze again$/);
    expect(notice).toHaveAttribute('role', 'status');

    // Asked for from this page: the project by its id, and this page says how far it is
    fireEvent.click(within(notice).getByRole('button', { name: 'Analyze again' }));
    expect(await screen.findByText(/Analysis collecting: Fetching the repository…/)).toBeInTheDocument();
    expect(asked).toEqual([`/api/v1/analyze?project=${PROJECT.id}`]);
    // While it runs the notice says so, and offers nothing to press twice
    await waitFor(() => expect(screen.getByTestId('engine-changed')).toHaveTextContent('What is shown is still what that version found: this one is analyzing it now.'));
    expect(within(screen.getByTestId('engine-changed')).queryByRole('button')).toBeNull();
  });

  it('are soon replaced where the project stays current, and can be at once', async () => {
    withProject(true, { staysCurrent: true });
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    const notice = await screen.findByTestId('engine-changed');
    expect(notice).toHaveTextContent('The server analyzes it again by itself, when it has nothing else to do.');
    expect(within(notice).getByRole('button', { name: 'Analyze now' })).toBeInTheDocument();
  });

  it('a repository that does not answer is said on every page: what is shown may be out of date', async () => {
    withProject(false, { staysCurrent: true, look: { at: new Date().toISOString(), found: 'unreachable', why: null, says: 'Its repository could not be looked at: The repository has no branch "gone".' } });
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    expect(await screen.findByTestId('unreachable')).toHaveTextContent('What is shown may be out of date.Its repository could not be looked at: The repository has no branch "gone". Looked at just now.');
  });

  it('are said without the button to whoever may not analyze', async () => {
    role.is = 'viewer';
    withProject(true);
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    const notice = await screen.findByTestId('engine-changed');
    expect(notice).toHaveTextContent('analyze it again to see what this one finds.');
    expect(within(notice).queryByRole('button')).toBeNull();
  });

  it('say nothing when the rules in force made them', async () => {
    withProject(false);
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    await screen.findByText('the list');
    expect(screen.queryByTestId('engine-changed')).not.toBeInTheDocument();
  });
});
