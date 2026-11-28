/**
 * Production page: an admin connects the metrics and sees the read at once;
 * firing alerts, the AI spend and the series are shown as read; a failed read
 * says why; viewers see the read but no form; no project says where to start.
 * Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ProductionPage from '../../app/production/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Role } from '../../lib/auth-context';
import { jsonResponse } from '../fixtures';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'admin' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

const SIGNALS = {
  source: 'https://app.example.com/metrics', read_at: '2026-11-28T07:00:00.000Z', ok: true, http_status: 200, duration_ms: 41,
  series_count: 3, unparsed_lines: 0, series_truncated: false,
  alerts: [{ name: 'breaks_unanswered', firing: true, series: 'app_alert{label="breaks_unanswered"}' }, { name: 'jobs_dead', firing: false, series: 'app_alert{label="jobs_dead"}' }],
  ai_spend: { usd: 4.98, window: '24h', series: ['app_ai_cost_usd_24h{label="all"}'] },
  series: [
    { key: 'app_ai_cost_usd_24h{label="all"}', value: 4.979573 },
    { key: 'app_alert{label="breaks_unanswered"}', value: 1 },
    { key: 'app_jobs{label="dead"}', value: 44 },
  ],
};
const SOURCE = { url: 'https://app.example.com/metrics', has_token: true, created_at: '2026-11-28T07:00:00.000Z', created_by: 'ada', updated_at: '2026-11-28T07:00:00.000Z', updated_by: 'ada' };
const PROJECT = { id: 'p1', name: 'WeRhythm (production)' };

describe('Production page', () => {
  let saved = false;

  beforeEach(() => {
    saved = false;
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === '/api/v1/production/source' && init?.method === 'PUT') {
        saved = true;
        return Promise.resolve(jsonResponse({ data: { project: PROJECT, source: SOURCE, signals: SIGNALS } }));
      }
      if (u === '/api/v1/production') {
        return Promise.resolve(jsonResponse({ data: saved ? { project: PROJECT, source: SOURCE, signals: SIGNALS } : { project: PROJECT, source: null, signals: null } }));
      }
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
  });

  it('an admin connects the metrics and sees the first read', async () => {
    render(<ProductionPage />, { wrapper: ProjectsProvider });
    const url = await screen.findByLabelText('Metrics URL');
    fireEvent.change(url, { target: { value: 'https://app.example.com/metrics' } });
    fireEvent.change(screen.getByLabelText(/Bearer token/), { target: { value: 'secret-token' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect and read' }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u, init]) => String(u) === '/api/v1/production/source' && init?.method === 'PUT');
      expect(call && JSON.parse(String(call[1].body))).toEqual({ url: 'https://app.example.com/metrics', token: 'secret-token' });
    });
    expect(await screen.findByText('Saved. Read 3 series just now.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Bearer token/)).toHaveValue('');
    expect(screen.getByText(/with a token \(stored encrypted, never shown\)/)).toBeInTheDocument();

    // the read: firing alert, AI spend, how it is used, the series
    const alerts = screen.getByRole('heading', { name: 'Alerts' }).closest('section')!;
    expect(within(alerts).getByText('breaks_unanswered')).toBeInTheDocument();
    expect(within(alerts).getByText('1 alert not firing')).toBeInTheDocument();
    expect(screen.getAllByText('$4.98').length).toBeGreaterThan(0);
    expect(screen.getByText(/bounds the impact of any model calls without an output cap that the analysis finds/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'jobs' } });
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2); // header + app_jobs
    expect(within(table).getByText('44')).toBeInTheDocument();
  });

  it('a failed read says why, and the analysis runs without it', async () => {
    saved = true;
    fetchMock.mockImplementation((url: string) => {
      if (String(url) === '/api/v1/production') {
        return Promise.resolve(jsonResponse({ data: { project: PROJECT, source: SOURCE, signals: { ...SIGNALS, ok: false, error: 'The endpoint refused the request (HTTP 401): check the token.', alerts: [], series: [], series_count: 0 } } }));
      }
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
    render(<ProductionPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText(/check the token\. The analysis runs without production evidence/)).toBeInTheDocument();
  });

  it('viewers see the read without the form or the actions', async () => {
    saved = true;
    auth.user = { userId: 'u2', username: 'vic', role: 'viewer' };
    render(<ProductionPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText('breaks_unanswered')).toBeInTheDocument();
    expect(screen.queryByLabelText('Metrics URL')).toBeNull();
    expect(screen.queryByRole('button', { name: /Read now/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove the metrics source' })).toBeNull();
  });

  it('without a project, it says where to start', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ error: 'Not Found', code: 'NO_PROJECT', message: 'Name the project with ?project=<id or slug>.' }, 404)));
    render(<ProductionPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText('No project yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Projects' })).toHaveAttribute('href', '/projects');
  });
});
