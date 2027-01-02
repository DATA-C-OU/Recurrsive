/**
 * Issues and pull requests, as an admin sees them: an account is connected
 * in each system with what that system asks for, its token is never shown,
 * each project says where its repository is and what turning issues on would
 * do before it is done, its issues go where they are sent, issues and
 * reviews are turned on apart, and a refusal is said where it was asked.
 * Only fetch (the network) is replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ConnectionsPage from '../../app/connections/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { ConnectedProject, Connections, Place, TeamAccount, TeamSystem } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const AT = '2026-12-12T10:00:00Z';
const SYSTEMS: TeamSystem[] = [
  { id: 'github', name: 'GitHub', home: 'github.com', example: null, is_one_host: false, asks_email: false, token_page: 'https://{host}/new', needs: { issues: 'Issues: read and write', pull_requests: 'Contents and Pull requests: read and write' }, calls: 'pull request', has_places: false },
  { id: 'gitlab', name: 'GitLab', home: 'gitlab.com', example: null, is_one_host: false, asks_email: false, token_page: 'https://{host}/-/tokens', needs: { issues: 'the scope api', pull_requests: 'the scopes api and write_repository' }, calls: 'merge request', has_places: false },
  { id: 'bitbucket', name: 'Bitbucket', home: 'bitbucket.org', example: null, is_one_host: true, asks_email: true, token_page: 'https://id.example.test/tokens', needs: { issues: null, pull_requests: 'the scopes of Bitbucket' }, calls: 'pull request', has_places: false },
  { id: 'azure', name: 'Azure DevOps', home: null, example: 'dev.azure.com/your-organization', is_one_host: false, asks_email: false, token_page: 'https://{host}/_usersSettings/tokens', needs: { issues: 'the scope Work Items', pull_requests: 'the scope Code' }, calls: 'pull request', has_places: true },
  { id: 'jira', name: 'Jira', home: null, example: 'your-team.atlassian.net', is_one_host: false, asks_email: true, token_page: 'https://id.example.test/tokens', needs: { issues: 'an account that may create issues', pull_requests: null }, calls: null, has_places: true },
  { id: 'linear', name: 'Linear', home: 'linear.app', example: null, is_one_host: true, asks_email: false, token_page: 'https://linear.app/keys', needs: { issues: 'a key that may create issues', pull_requests: null }, calls: null, has_places: true },
];
const REPOSITORY: Place = { system: 'github', host: 'github.com', at: 'org/app', name: 'org/app' };
const SHOP: Place = { system: 'jira', host: 'team.atlassian.net', at: 'SHOP', name: 'Shop (SHOP)' };
const OFF = { on: false, since: null, by: null };
const account = (system: string, host: string): TeamAccount => ({ system, host, acts_as: 'octo', api_url: `https://api.${host}`, created_at: AT, created_by: 'ada' });
const project = (over: Partial<Omit<ConnectedProject, 'issues'>> = {}, issues: Partial<ConnectedProject['issues']> = {}): ConnectedProject => ({
  project_id: 'p1', project: 'App', slug: 'app', repository: REPOSITORY, address: 'https://github.com/org/app', pull_requests: OFF, ...over,
  issues: { ...OFF, place: over.repository === undefined ? REPOSITORY : over.repository, own: over.repository === undefined ? REPOSITORY : over.repository, last_error: null, to_open: 0, to_close: 0, public: null, withheld: 0, open: 0, closed: 0, ...issues },
});

let state: Connections;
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
    if (method !== 'GET' && options.refuse) return Promise.resolve(jsonResponse({ error: 'Unprocessable Entity', message: options.refuse.message }, options.refuse.status));
    if (u === '/api/v1/connections') return Promise.resolve(jsonResponse({ data: state }));
    if (u.startsWith('/api/v1/connections/places?')) return Promise.resolve(jsonResponse({ data: u.includes('system=jira') ? [SHOP, { ...SHOP, at: 'OPS', name: 'Operations (OPS)' }] : [], total: 2 }));
    if (u === '/api/v1/connections/accounts' && method === 'PUT') {
      const saved = account(body.system, body.host);
      state = { ...state, accounts: [...state.accounts, saved] };
      return Promise.resolve(jsonResponse({ data: saved }));
    }
    const id = /^\/api\/v1\/connections\/projects\/([^/?]+)$/.exec(u)?.[1];
    if (id && method === 'PUT') {
      const now = { on: true, since: AT, by: 'ada' };
      const place = body.issues_in && { ...body.issues_in, name: 'Shop (SHOP)' };
      state = { ...state, projects: state.projects.map((p) => (p.project_id !== id ? p : {
        ...p,
        ...(body.issues === undefined && !place ? {} : { issues: { ...p.issues, ...(body.issues === false ? OFF : now), ...(place ? { place } : {}), to_open: 0, open: body.issues === false ? p.issues.open : p.issues.to_open } }),
        ...(body.pull_requests === undefined ? {} : { pull_requests: body.pull_requests ? now : OFF }),
      })) };
      return Promise.resolve(jsonResponse({ data: { ...state.projects.find((p) => p.project_id === id), changed: body.issues === false || body.pull_requests !== undefined ? 0 : 2, error: null } }));
    }
    return Promise.resolve(jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const open = () => render(<ConnectionsPage />, { wrapper: ProjectsProvider });
const row = async (slug: string) => within(await screen.findByTestId(`connected-${slug}`));
const form = async () => within(await screen.findByRole('form', { name: 'Connect a system' }));

describe('Issues and pull requests', () => {
  beforeEach(() => goTo('/connections'));

  it('connects the host a project waits for, without keeping the token on the page, and issues can then be turned on', async () => {
    state = { systems: SYSTEMS, accounts: [], projects: [project({}, { to_open: 2, withheld: 1 }), project({ project_id: 'p2', project: 'Local', slug: 'local', repository: null, address: '/srv/local' })] };
    serve();
    open();
    const app = await row('app');
    expect(app.getByText('github.com/org/app')).toBeInTheDocument();
    expect(app.getByText('Turning it on opens or reopens 2 issues for decisions already made.')).toBeInTheDocument();
    expect(screen.getAllByTestId('needs-account').map((e) => e.textContent)).toEqual(['One project is on github.com, which is not connected yet.']);
    expect(app.getByTestId('withheld')).toHaveTextContent('1 security or privacy opportunity is opened as issues only where strangers cannot read them; that is asked when issues are turned on.');
    for (const its of app.getAllByRole('switch')) expect(its).toBeDisabled();
    const local = await row('local');
    expect(local.getByText('/srv/local: on no system connected here, so nothing can be turned on for it.')).toBeInTheDocument();
    expect(local.queryByRole('switch')).toBeNull();

    const connect = await form();
    expect(connect.getByRole('radio', { name: 'GitHub' })).toBeChecked();
    expect(connect.getByLabelText('Host')).toHaveValue('github.com');
    expect(connect.getByRole('link', { name: 'Make a token on GitHub' })).toHaveAttribute('href', 'https://github.com/new');
    expect(connect.getByText('For pull requests: Contents and Pull requests: read and write.')).toBeInTheDocument();
    fireEvent.change(connect.getByLabelText('Token'), { target: { value: 'github_pat_secret-value' } });
    fireEvent.click(connect.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText('GitHub takes the token, as octo. It is stored encrypted and cannot be shown again.')).toBeInTheDocument();
    expect(sent[0]).toEqual({ method: 'PUT', url: '/api/v1/connections/accounts', body: { system: 'github', host: 'github.com', token: 'github_pat_secret-value' } });
    expect(document.body.innerHTML).not.toContain('github_pat_secret-value');
    expect(screen.queryByRole('form', { name: 'Connect a system' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Connect another' })).toBeInTheDocument();

    const tracked = await row('app');
    fireEvent.click(await tracked.findByRole('switch', { name: "Work App's opportunities as issues" }));
    expect(await tracked.findByText('Issues go to GitHub, org/app: 2 issues brought up to date.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/projects/p1', body: { issues: true } });
    expect(await tracked.findByText(/2 open issues, 0 closed$/)).toBeInTheDocument();
  });

  it('asks each system for what it needs, and sends a project\'s issues where its team has them', async () => {
    state = { systems: SYSTEMS, accounts: [account('github', 'github.com')], projects: [project(), project({ project_id: 'p2', project: 'Local', slug: 'local', repository: null, address: '/srv/local' })] };
    serve();
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Connect another' }));
    const connect = await form();
    fireEvent.click(connect.getByRole('radio', { name: 'Linear' }));
    expect(connect.queryByLabelText('Host')).toBeNull();
    fireEvent.click(connect.getByRole('radio', { name: 'Jira' }));
    fireEvent.change(connect.getByLabelText('Host'), { target: { value: 'https://team.atlassian.net/jira/projects' } });
    fireEvent.change(connect.getByLabelText('E-mail address of the account'), { target: { value: 'ana@example.test' } });
    fireEvent.change(connect.getByLabelText('Token'), { target: { value: 'a-jira-token' } });
    fireEvent.click(connect.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText(/^Jira takes the token, as octo\./)).toBeInTheDocument();
    expect(sent[0]).toEqual({ method: 'PUT', url: '/api/v1/connections/accounts', body: { system: 'jira', host: 'team.atlassian.net', token: 'a-jira-token', email: 'ana@example.test' } });

    // Before issues are on, a place is chosen and nothing is sent
    const app = await row('app');
    const where = await app.findByRole('combobox', { name: "Where App's issues go" });
    expect(within(where).getAllByRole('option').map((o) => o.textContent)).toEqual(['GitHub: org/app', 'Jira: Shop (SHOP)', 'Jira: Operations (OPS)']);
    fireEvent.change(where, { target: { value: 'jira team.atlassian.net SHOP' } });
    expect(sent).toHaveLength(1);
    fireEvent.click(app.getByRole('switch', { name: /as issues$/ }));
    expect(await app.findByText('Issues go to Jira, Shop (SHOP): 2 issues brought up to date.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/projects/p1', body: { issues_in: { system: 'jira', host: 'team.atlassian.net', at: 'SHOP' } } });

    // A project whose code is on no system can have its issues there too
    const local = await row('local');
    expect(local.getByRole('switch', { name: /as issues$/ })).toBeDisabled();
    fireEvent.change(local.getByRole('combobox'), { target: { value: 'jira team.atlassian.net OPS' } });
    expect(local.getByRole('switch', { name: /as issues$/ })).toBeEnabled();
    expect(local.queryByRole('switch', { name: /pull requests$/ })).toBeNull();
  });

  it("says a system's refusal where it was asked, and the last call that failed", async () => {
    state = {
      systems: SYSTEMS, accounts: [account('github', 'github.com')],
      projects: [
        project(),
        project({ project_id: 'p3', project: 'Api', slug: 'api', repository: { ...REPOSITORY, at: 'org/api', name: 'org/api' } }, { on: true, since: '2026-12-11T09:00:00Z', by: 'ada', open: 1, closed: 3, public: true, withheld: 2,
          last_error: { at: '2026-12-12T09:30:00Z', message: 'github.com answered 401: it does not take the token (wrong, expired or revoked?).' } }),
      ],
    };
    serve({ refuse: { status: 422, message: 'github.com answered 404: the token cannot reach the issues of org/app (it needs Issues: read and write).' } });
    open();
    const api = await row('api');
    expect(api.getByText(/1 open issue, 3 closed$/)).toBeInTheDocument();
    expect(api.getByTestId('withheld')).toHaveTextContent('Anyone can read org/api: 2 security or privacy opportunities are not opened as issues there, where anyone could read them before the fix. Report them privately, as a security advisory.');
    expect(api.getByRole('alert').textContent).toMatch(/^The last call to the tracker failed \(.+\): github\.com answered 401: it does not take the token \(wrong, expired or revoked\?\)\.$/);

    const app = await row('app');
    fireEvent.click(app.getByRole('switch', { name: /as issues$/ }));
    expect((await app.findByRole('alert')).textContent).toContain('the token cannot reach the issues of org/app');
    expect(app.getByRole('switch', { name: /as issues$/ })).not.toBeChecked();
  });

  it('turns reviews on and off by themselves, in the words of the system they are in', async () => {
    const gitlab: Place = { system: 'gitlab', host: 'gitlab.com', at: 'org/app', name: 'org/app' };
    state = { systems: SYSTEMS, accounts: [account('gitlab', 'gitlab.com')], projects: [project({ repository: gitlab })] };
    serve();
    open();
    const app = await row('app');
    const its = () => app.getByRole('switch', { name: "Let App's proven fixes be opened as merge requests" });
    expect(app.getByText(/Nothing is opened by itself, and nothing is merged\./)).toBeInTheDocument();
    fireEvent.click(its());
    expect(await app.findByText('Analysts can open proven fixes as merge requests on org/app.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ method: 'PUT', url: '/api/v1/connections/projects/p1', body: { pull_requests: true } });
    expect(await app.findByText(/^Since .+ by ada$/)).toBeInTheDocument();
    expect(app.getByRole('switch', { name: /as issues$/ })).not.toBeChecked();
    fireEvent.click(its());
    expect(await app.findByText('No merge request is opened from now on. Those that were stay as they are.')).toBeInTheDocument();
    expect(sent.at(-1)).toMatchObject({ body: { pull_requests: false } });
  });

  it('knows an Azure DevOps organization from any address in it, and sends a Bitbucket project\'s issues elsewhere', async () => {
    const bitbucket: Place = { system: 'bitbucket', host: 'bitbucket.org', at: 'org/app', name: 'org/app' };
    state = { systems: SYSTEMS, accounts: [account('bitbucket', 'bitbucket.org')], projects: [project({ repository: bitbucket }, { place: null, own: null })] };
    serve();
    open();
    const app = await row('app');
    expect(app.getByText('Bitbucket keeps none: connect Azure DevOps, Jira, or Linear, and choose where they go.')).toBeInTheDocument();
    expect(app.getByRole('switch', { name: /as issues$/ })).toBeDisabled();
    expect(app.getByRole('switch', { name: /as pull requests$/ })).toBeEnabled();

    fireEvent.click(await screen.findByRole('button', { name: 'Connect another' }));
    const connect = await form();
    fireEvent.click(connect.getByRole('radio', { name: 'Bitbucket' }));
    expect(connect.queryByLabelText('Host')).toBeNull();
    fireEvent.click(connect.getByRole('radio', { name: 'Azure DevOps' }));
    expect(connect.queryByRole('link', { name: /Make a token/ })).toBeNull();
    fireEvent.change(connect.getByLabelText('Host'), { target: { value: 'https://dev.azure.com/acme/Shop/_git/app' } });
    expect(connect.getByRole('link', { name: 'Make a token on Azure DevOps' })).toHaveAttribute('href', 'https://dev.azure.com/acme/_usersSettings/tokens');
    fireEvent.change(connect.getByLabelText('Token'), { target: { value: 'an-azure-token' } });
    fireEvent.click(connect.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText(/^Azure DevOps takes the token/)).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ body: { system: 'azure', host: 'dev.azure.com/acme' } });
  });
});
