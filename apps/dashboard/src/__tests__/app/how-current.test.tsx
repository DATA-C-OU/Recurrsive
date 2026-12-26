/**
 * How current a project is has one answer and one place: beside the title of
 * each of its pages, with the way to analyze it. Its Overview says in full
 * what a person has to do something about, and no page is interrupted by what
 * the server settles by itself. Only fetch is replaced.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Page } from '@/components/page';
import { howCurrent } from '@/lib/how-current';
import type { AnalysisStatus, Project } from '@/lib/api';
import OverviewPage from '../../app/projects/[project]/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

const role = vi.hoisted(() => ({ is: 'analyst' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: role.is }, loading: false }) }));

const idle: AnalysisStatus = { phase: 'complete', progress: 100, message: 'Analysis complete', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, waiting: null, running: null, queued: 0 };
const NOW = new Date().toISOString();
const UNREACHABLE = { at: NOW, found: 'unreachable', why: null, says: 'Its repository could not be looked at: The repository has no branch "gone".' } as const;
let status: AnalysisStatus = idle;
let asked: string[] = [];

function serve(more: Partial<Project> = {}) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: status }));
    if (u.startsWith('/api/v1/analyze') && init?.method === 'POST') {
      asked.push(u);
      status = { ...idle, phase: 'collecting', progress: 40, message: 'Fetching the repository…' };
      return Promise.resolve(jsonResponse({ message: 'Analysis started', project: { id: PROJECT.id, name: PROJECT.name, slug: PROJECT.slug }, status }, 202));
    }
    return Promise.resolve(answerProjects(u, [{ ...PROJECT, lastAnalysis: NOW, commit: 'abcdef0123456789', ...more }]) ?? jsonResponse({ data: [], total: 0 }));
  });
}

beforeEach(() => {
  role.is = 'analyst';
  status = idle;
  asked = [];
});

const page = () => renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');

describe('beside the title of every page of a project', () => {
  it('stands how current it is, from which code, and what the server saw', async () => {
    serve({ staysCurrent: true, look: { at: NOW, found: 'current', why: null, says: 'Its code is as it was analyzed.' } });
    page();
    const control = await screen.findByTestId('how-current');
    expect(within(control).getByRole('button', { name: /^Analyzed just now/ })).toHaveAttribute('popovertarget');
    const panel = within(control).getByRole('group', { hidden: true });
    expect(panel).toHaveAttribute('aria-label', 'How current this project is');
    expect(panel).toHaveTextContent('Its code is as it was analyzed.The server last looked just now.');
    expect(within(panel).getByRole('link', { name: 'abcdef0123', hidden: true })).toHaveAttribute('href', `${PROJECT.commitsUrl}abcdef0123456789`);
    // How the server keeps it is an admin's to change
    expect(within(panel).queryByRole('link', { name: 'How it stays current', hidden: true })).toBeNull();
  });

  it('it is analyzed from there, and says how far it is, with nothing to press twice', async () => {
    serve({ engineChanged: true });
    page();
    const control = await screen.findByTestId('how-current');
    expect(control).toHaveTextContent(/^Out of date/);
    fireEvent.click(within(control).getByRole('button', { name: 'Analyze now', hidden: true }));
    await waitFor(() => expect(control).toHaveTextContent(/^Analyzing, 40%/));
    expect(asked).toEqual([`/api/v1/analyze?project=${PROJECT.id}`]);
    expect(within(control).getByRole('progressbar', { hidden: true })).toHaveAttribute('aria-valuenow', '40');
    expect(within(control).getByRole('status')).toHaveTextContent(/^Analyzing$/);
    expect(within(control).queryByRole('button', { name: 'Analyze now', hidden: true })).toBeNull();
  });

  it('whoever may not analyze reads it without the button', async () => {
    role.is = 'viewer';
    serve({ engineChanged: true });
    page();
    const control = await screen.findByTestId('how-current');
    expect(control).toHaveTextContent('Analyze it again to see what this one finds.');
    expect(within(control).queryByRole('button', { name: 'Analyze now', hidden: true })).toBeNull();
  });

  it('nothing else interrupts the page, whatever its state', async () => {
    serve({ engineChanged: true, look: UNREACHABLE, staysCurrent: true });
    page();
    await screen.findByTestId('how-current');
    expect(screen.queryByTestId('currency')).toBeNull();
  });
});

describe('on the Overview', () => {
  it('what a person has to do something about is said in full', async () => {
    serve({ staysCurrent: true, look: UNREACHABLE });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('currency')).toHaveTextContent('May be out of date.Its repository could not be looked at: The repository has no branch "gone".');
  });

  it('what the server settles by itself is not', async () => {
    serve({ staysCurrent: true, engineChanged: true });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('how-current')).toHaveTextContent('The server analyzes it again by itself, when it has nothing else to do.');
    expect(screen.queryByTestId('currency')).toBeNull();
  });
});

describe('how current a project is', () => {
  const of = (more: Partial<Project>, s?: Partial<AnalysisStatus>) => howCurrent({ ...PROJECT, lastAnalysis: NOW, ...more }, s && { ...idle, ...s });

  it('has one answer: what is under way, then what failed, then what may be out of date', () => {
    const failed = { at: NOW, error: 'the clone failed.' };
    expect(of({ lastFailure: failed, look: UNREACHABLE }, { phase: 'analyzing', progress: 12 })).toMatchObject({ short: 'Analyzing, 12%', busy: true, asks: false });
    expect(of({ lastFailure: failed, look: UNREACHABLE })).toMatchObject({ tone: 'danger', asks: true, says: expect.stringMatching(/^It failed just now: the clone failed\. What is shown is what the analysis before it found\.$/) });
    expect(of({ engineChanged: true, look: UNREACHABLE })).toMatchObject({ short: 'May be out of date', tone: 'warning', asks: true });
    expect(of({ engineChanged: true })).toMatchObject({ short: 'Out of date', asks: true });
    expect(of({ engineChanged: true, staysCurrent: true })).toMatchObject({ short: 'Analyzed just now', tone: 'neutral', asks: false });
  });

  it('says that nobody looks where nobody does', () => {
    expect(of({ staysCurrent: false }).says).toMatch(/^The server does not look whether its code has moved since/);
    expect(of({ staysCurrent: true, look: null }).says).toBe('The server looks at its code by itself, and analyzes it again when this is out of date.');
    expect(howCurrent({ ...PROJECT, lastAnalysis: null })).toMatchObject({ short: 'Not analyzed yet', asks: false });
  });
});
