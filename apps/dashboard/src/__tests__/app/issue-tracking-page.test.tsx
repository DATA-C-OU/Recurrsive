/**
 * Issue tracking, as an admin sees it: a token is saved per host and never
 * shown, each project says where its issues would go and what turning
 * tracking on would do before it is done, a project that cannot be tracked
 * says why, the server's refusal is said where it was asked, and the last
 * call that failed is shown on its project. Only fetch (the network) is
 * replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import IssueTrackingPage from '../../app/issue-tracking/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { IssueConnections, IssueTrackingProject } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const project = (over: Partial<IssueTrackingProject>): IssueTrackingProject => ({
  project_id: 'p1', project: 'App', slug: 'app', repository: 'org/app', host: 'github.com', tracked: false,
  enabled_at: null, enabled_by: null, last_error: null, to_open: 0, to_close: 0, public: null, withheld: 0, open_issues: 0, closed_issues: 0, ...over,
});

let state: IssueConnections;
const sent: Array<{ method: string; url: string; body: unknown }> = [];

function serve(options: { refuseTracking?: { status: number; message: string } } = {}) {
  sent.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const projects = answerProjects(u);
    if (projects) return Promise.resolve(projects);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (method !== 'GET') sent.push({ method, url: u, body });
    if (u === '/api/v1/connections/issues' && method === 'GET') return Promise.resolve(jsonResponse({ data: state }));
    const host = /^\/api\/v1\/connections\/issues\/hosts\/([^/?]+)$/.exec(u)?.[1];
    if (host && method === 'PUT') {
      const saved = { host: decodeURIComponent(host), api_url: body.api_url ?? 'https://api.github.com', created_at: '2026-12-12T10:00:00Z', created_by: 'ada' };
      state = { ...state, hosts: [...state.hosts, saved] };
      return Promise.resolve(jsonResponse({ data: saved }));
    }
    const id = /^\/api\/v1\/connections\/issues\/projects\/([^/?]+)$/.exec(u)?.[1];
    if (id && method === 'PUT') {
      if (options.refuseTracking) return Promise.resolve(jsonResponse({ error: 'Bad Gateway', message: options.refuseTracking.message }, options.refuseTracking.status));
      state = { ...state, projects: state.projects.map((p) => (p.project_id === id ? { ...p, tracked: body.enabled, to_open: 0, to_close: 0, open_issues: body.enabled ? p.to_open : p.open_issues } : p)) };
      return Promise.resolve(jsonResponse({ data: { project_id: id, enabled: body.enabled, repository: 'org/app', host: 'github.com', changed: 2, error: null } }));
    }
    return Promise.resolve(jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const row = async (slug: string) => within(await screen.findByTestId(`tracking-${slug}`));

describe('Issue tracking', () => {
  beforeEach(() => goTo('/issue-tracking'));

  it('saves a token per host without keeping it on the page, and a project on that host can then be tracked', async () => {
    state = { hosts: [], projects: [project({ to_open: 2, withheld: 1 }), project({ project_id: 'p2', project: 'Local', slug: 'local', repository: null, host: null })] };
    serve();
    render(<IssueTrackingPage />, { wrapper: ProjectsProvider });

    const app = await row('app');
    expect(app.getByText('github.com/org/app')).toBeInTheDocument();
    expect(app.getByText('Turning it on opens or reopens 2 issues for decisions already made.')).toBeInTheDocument();
    // What a host's projects wait for is said once, above them
    expect(screen.getAllByTestId('needs-token').map((e) => e.textContent)).toEqual(['Save a token for github.com above first: its project can be tracked then.']);
    expect(app.getByTestId('withheld')).toHaveTextContent('1 security or privacy opportunity is opened as issues only if the repository is private; its visibility is read when tracking is turned on.');
    expect(app.getByRole('switch', { name: "Track App's opportunities as issues" })).toBeDisabled();
    const local = await row('local');
    expect(local.getByText(/^Not a repository on a GitHub host/)).toBeInTheDocument();
    expect(local.getByRole('switch')).toBeDisabled();

    const form = within(screen.getByRole('form', { name: 'Save an issues token' }));
    const token = form.getByLabelText('Token');
    fireEvent.change(token, { target: { value: 'github_pat_secret-value' } });
    fireEvent.click(form.getByRole('button', { name: 'Save token' }));
    expect(await screen.findByText('Token saved for github.com. It is stored encrypted and cannot be shown again.')).toBeInTheDocument();
    expect(sent[0]).toEqual({ method: 'PUT', url: '/api/v1/connections/issues/hosts/github.com', body: { token: 'github_pat_secret-value' } });
    expect((token as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).not.toContain('github_pat_secret-value');

    const tracked = await row('app');
    const toggle = await tracked.findByRole('switch', { name: "Track App's opportunities as issues" });
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    expect(await tracked.findByText('Tracking org/app: 2 issues brought up to date.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/issues/projects/p1', body: { enabled: true } });
    expect(await tracked.findByText(/2 open issues, 0 closed$/)).toBeInTheDocument();
  });

  it("says the tracker's refusal on the project it was asked for, and the last call that failed", async () => {
    state = {
      hosts: [{ host: 'github.com', api_url: 'https://api.github.com', created_at: '2026-12-12T10:00:00Z', created_by: 'ada' }],
      projects: [
        project({}),
        project({ project_id: 'p3', project: 'Api', slug: 'api', repository: 'org/api', tracked: true, enabled_at: '2026-12-11T09:00:00Z', enabled_by: 'ada', open_issues: 1, closed_issues: 3, public: true, withheld: 2,
          last_error: { at: '2026-12-12T09:30:00Z', message: 'github.com answered 401: the token was refused (expired or revoked?).' } }),
      ],
    };
    serve({ refuseTracking: { status: 502, message: "github.com answered 404: the token cannot reach org/app's issues (it needs Issues: read and write on that repository)." } });
    render(<IssueTrackingPage />, { wrapper: ProjectsProvider });

    const api = await row('api');
    expect(api.getByText(/1 open issue, 3 closed$/)).toBeInTheDocument();
    expect(api.getByTestId('withheld')).toHaveTextContent('Public repository: 2 security or privacy opportunities are not opened as issues, where anyone could read them before the fix. Report them privately, as a security advisory.');
    expect(api.getByRole('alert').textContent).toMatch(/^The last call to the tracker failed \(.+\): github\.com answered 401: the token was refused \(expired or revoked\?\)\.$/);

    const app = await row('app');
    fireEvent.click(app.getByRole('switch'));
    expect((await app.findByRole('alert')).textContent).toContain("the token cannot reach org/app's issues");
    expect(app.getByRole('switch')).not.toBeChecked();
  });
});
