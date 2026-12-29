/**
 * GitHub, as an admin sees it: a token is saved per host and never shown,
 * each project says where its repository is and what turning issues on would
 * do before it is done, issues and pull requests are turned on apart, a
 * project that is not there says so, the server's refusal is said where it
 * was asked, and the last call that failed is shown on its project. Only
 * fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import GitHubPage from '../../app/github/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { GitHubConnection, GitHubProject } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const OFF = { on: false, since: null, by: null };
const project = (over: Partial<Omit<GitHubProject, 'issues'>> = {}, issues: Partial<GitHubProject['issues']> = {}): GitHubProject => ({
  project_id: 'p1', project: 'App', slug: 'app', repository: 'org/app', host: 'github.com', pull_requests: OFF, ...over,
  issues: { ...OFF, last_error: null, to_open: 0, to_close: 0, public: null, withheld: 0, open: 0, closed: 0, ...issues },
});

let state: GitHubConnection;
const sent: Array<{ method: string; url: string; body: unknown }> = [];

function serve(options: { refuse?: { status: number; message: string } } = {}) {
  sent.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const projects = answerProjects(u);
    if (projects) return Promise.resolve(projects);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (method !== 'GET') sent.push({ method, url: u, body });
    if (u === '/api/v1/connections/github' && method === 'GET') return Promise.resolve(jsonResponse({ data: state }));
    const host = /^\/api\/v1\/connections\/github\/hosts\/([^/?]+)$/.exec(u)?.[1];
    if (host && method === 'PUT') {
      const saved = { host: decodeURIComponent(host), api_url: body.api_url ?? 'https://api.github.com', created_at: '2026-12-12T10:00:00Z', created_by: 'ada' };
      state = { ...state, hosts: [...state.hosts, saved] };
      return Promise.resolve(jsonResponse({ data: saved }));
    }
    const id = /^\/api\/v1\/connections\/github\/projects\/([^/?]+)$/.exec(u)?.[1];
    if (id && method === 'PUT') {
      if (options.refuse) return Promise.resolve(jsonResponse({ error: 'Unprocessable Entity', message: options.refuse.message }, options.refuse.status));
      const now = { on: true, since: '2026-12-12T10:00:00Z', by: 'ada' };
      state = { ...state, projects: state.projects.map((p) => (p.project_id !== id ? p : {
        ...p,
        ...(body.issues === undefined ? {} : { issues: { ...p.issues, ...(body.issues ? now : OFF), to_open: 0, open: body.issues ? p.issues.to_open : p.issues.open } }),
        ...(body.pull_requests === undefined ? {} : { pull_requests: body.pull_requests ? now : OFF }),
      })) };
      return Promise.resolve(jsonResponse({ data: { ...state.projects.find((p) => p.project_id === id), changed: body.issues ? 2 : 0, error: null } }));
    }
    return Promise.resolve(jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const row = async (slug: string) => within(await screen.findByTestId(`github-${slug}`));

describe('GitHub', () => {
  beforeEach(() => goTo('/github'));

  it('saves a token per host without keeping it on the page, and issues can then be turned on for a project on that host', async () => {
    state = { hosts: [], projects: [project({}, { to_open: 2, withheld: 1 }), project({ project_id: 'p2', project: 'Local', slug: 'local', repository: null, host: null })] };
    serve();
    render(<GitHubPage />, { wrapper: ProjectsProvider });

    const app = await row('app');
    expect(app.getByText('github.com/org/app')).toBeInTheDocument();
    expect(app.getByText('Turning it on opens or reopens 2 issues for decisions already made.')).toBeInTheDocument();
    // What a host's projects wait for is said once, above them
    expect(screen.getAllByTestId('needs-token').map((e) => e.textContent)).toEqual(['Save a token for github.com above first: its project waits for it.']);
    expect(app.getByTestId('withheld')).toHaveTextContent('1 security or privacy opportunity is opened as issues only if the repository is private; its visibility is read when issues are turned on.');
    for (const its of app.getAllByRole('switch')) expect(its).toBeDisabled();
    const local = await row('local');
    expect(local.getByText(/^Not a repository on a GitHub host/)).toBeInTheDocument();
    expect(local.queryByRole('switch')).toBeNull();

    const form = within(screen.getByRole('form', { name: 'Save a GitHub token' }));
    const token = form.getByLabelText('Token');
    fireEvent.change(token, { target: { value: 'github_pat_secret-value' } });
    fireEvent.click(form.getByRole('button', { name: 'Save token' }));
    expect(await screen.findByText('Token saved for github.com. It is stored encrypted and cannot be shown again.')).toBeInTheDocument();
    expect(sent[0]).toEqual({ method: 'PUT', url: '/api/v1/connections/github/hosts/github.com', body: { token: 'github_pat_secret-value' } });
    expect((token as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).not.toContain('github_pat_secret-value');

    const tracked = await row('app');
    const toggle = await tracked.findByRole('switch', { name: "Work App's opportunities as issues" });
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    expect(await tracked.findByText("Working in org/app's issues: 2 issues brought up to date.")).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/github/projects/p1', body: { issues: true } });
    expect(await tracked.findByText(/2 open issues, 0 closed$/)).toBeInTheDocument();
  });

  it("says the tracker's refusal on the project it was asked for, and the last call that failed", async () => {
    state = {
      hosts: [{ host: 'github.com', api_url: 'https://api.github.com', created_at: '2026-12-12T10:00:00Z', created_by: 'ada' }],
      projects: [
        project(),
        project({ project_id: 'p3', project: 'Api', slug: 'api', repository: 'org/api' }, { on: true, since: '2026-12-11T09:00:00Z', by: 'ada', open: 1, closed: 3, public: true, withheld: 2,
          last_error: { at: '2026-12-12T09:30:00Z', message: 'github.com answered 401: the token was refused (expired or revoked?).' } }),
      ],
    };
    serve({ refuse: { status: 422, message: "github.com answered 404: the token cannot reach org/app's issues (it needs Issues: read and write on that repository)." } });
    render(<GitHubPage />, { wrapper: ProjectsProvider });

    const api = await row('api');
    expect(api.getByText(/1 open issue, 3 closed$/)).toBeInTheDocument();
    expect(api.getByTestId('withheld')).toHaveTextContent('Public repository: 2 security or privacy opportunities are not opened as issues, where anyone could read them before the fix. Report them privately, as a security advisory.');
    expect(api.getByRole('alert').textContent).toMatch(/^The last call to the tracker failed \(.+\): github\.com answered 401: the token was refused \(expired or revoked\?\)\.$/);

    const app = await row('app');
    fireEvent.click(app.getByRole('switch', { name: /as issues$/ }));
    expect((await app.findByRole('alert')).textContent).toContain("the token cannot reach org/app's issues");
    expect(app.getByRole('switch', { name: /as issues$/ })).not.toBeChecked();
  });

  it('turns pull requests on and off by themselves, saying who opens them', async () => {
    state = { hosts: [{ host: 'github.com', api_url: 'https://api.github.com', created_at: '2026-12-12T10:00:00Z', created_by: 'ada' }], projects: [project()] };
    serve();
    render(<GitHubPage />, { wrapper: ProjectsProvider });
    const app = await row('app');
    const its = () => app.getByRole('switch', { name: "Let App's proven fixes be opened as pull requests" });
    expect(app.getByText(/Nothing is opened by itself, and nothing is merged\./)).toBeInTheDocument();
    fireEvent.click(its());
    expect(await app.findByText('Analysts can open proven fixes as pull requests on org/app.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/github/projects/p1', body: { pull_requests: true } });
    expect(await app.findByText(/^Since .+ by ada$/)).toBeInTheDocument();
    expect(app.getByRole('switch', { name: /as issues$/ })).not.toBeChecked();
    fireEvent.click(its());
    expect(await app.findByText('No pull request is opened from now on. Those that were stay as they are.')).toBeInTheDocument();
    expect(sent.at(-1)).toMatchObject({ body: { pull_requests: false } });
  });
});
