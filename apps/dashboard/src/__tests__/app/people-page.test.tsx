/**
 * People: one list of who is here and who was invited. One way in, a link
 * per person, one or several asked for at once; what each person can get in
 * with is read when their row is opened, and ended there; a role is given
 * only after the page says what it allows. Only fetch (the network) is
 * replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PeoplePage from '../../app/people/page';
import { emailsIn } from '../../components/invite-people';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Invite, Person } from '../../lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const AT = '2026-12-01T07:00:00.000Z';
const person = (id: string, username: string, extra: Partial<Person> = {}): Person => ({
  id, username, email: `${username}@example.org`, role: 'viewer', displayName: username, status: 'active', authMethod: 'local', createdAt: AT, updatedAt: AT, lastSignInAt: null, sessions: 0, apiKeys: 0, ...extra,
});
const invite = (email: string, extra: Partial<Invite> = {}): Invite => ({ id: `i-${email}`, email, role: 'viewer', invitedBy: 'ada', status: 'pending', createdAt: AT, expiresAt: '2026-12-08T07:00:00.000Z', ...extra });
const ACCESS = {
  sessions: [{ id: 's1', created_at: AT, last_seen_at: AT, expires_at: AT, ip_address: '203.0.113.9', user_agent: 'curl/8.1', method: 'link', provider: null, current: false }],
  apiKeys: [{ id: 'k1', name: 'ci', userId: 'u2', owner: 'grace', role: 'viewer', createdAt: AT, lastUsedAt: null, expiresAt: null }],
  agents: [{ id: 'a1', name: 'Claude Code', site: 'claude.ai', role: 'analyst', createdAt: AT, lastUsedAt: null }],
};

const sent: { url: string; method: string; body?: unknown }[] = [];
let refuses: Record<string, string> = {};
function serve(people: Person[], invites: Invite[] = []) {
  sent.length = 0;
  refuses = {};
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      if (url.endsWith('/access')) return Promise.resolve(jsonResponse({ data: ACCESS }));
      if (url === '/api/v1/users') return Promise.resolve(jsonResponse({ data: people, total: people.length }));
      if (url === '/api/v1/invites') return Promise.resolve(jsonResponse({ data: invites, total: invites.length }));
      return Promise.resolve(answerProjects(url) ?? jsonResponse({ data: [], total: 0 }));
    }
    const body = init?.body ? JSON.parse(String(init.body)) as { email?: string; role?: string } : undefined;
    sent.push({ url, method, ...(body ? { body } : {}) });
    const why = refuses[body?.email ?? ''];
    if (why) return Promise.resolve(jsonResponse({ error: 'Conflict', message: why }, 409));
    if (url.endsWith('/invites')) return Promise.resolve(jsonResponse({ data: { ...invite(body!.email!), token: `token-of-${body!.email}` } }, 201));
    if (url.endsWith('/password-link')) return Promise.resolve(jsonResponse({ data: { id: 'l1', token: 'token-to-a-password', expiresAt: AT } }, 201));
    return Promise.resolve(jsonResponse({ data: people[1] }));
  });
}

async function openPerson(name: string) {
  const row = await screen.findByTestId(`person-${name}`);
  (row as HTMLDetailsElement).open = true;
  fireEvent(row, new Event('toggle'));
  return within(row);
}

beforeEach(() => goTo('/people'));
const show = () => render(<PeoplePage />, { wrapper: ProjectsProvider });

describe('inviting', () => {
  it('makes a link for each address pasted, keeps those refused with the reason, and shows each link whole, this once', async () => {
    serve([person('u1', 'ada', { role: 'admin' })]);
    refuses = { 'here@example.org': 'here@example.org already has an account here.' };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Invite people' }));
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'Grace Hopper <grace@example.org>, linus@example.org\nhere@example.org\nnot-an-address' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'analyst' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make 4 links' }));

    const made = await screen.findByText('2 links, each for one person to join as an analyst');
    const box = made.closest('[role="status"]')!;
    expect(box).toHaveTextContent(`${window.location.origin}/link#token-of-grace@example.org`);
    expect(box).toHaveTextContent(`${window.location.origin}/link#token-of-linus@example.org`);
    expect(within(box as HTMLElement).getByRole('button', { name: 'Copy all the links' })).toBeInTheDocument();
    expect(sent).toHaveLength(3); // what is no address is not asked for
    expect(sent.every((r) => r.url === '/api/v1/invites' && (r.body as { role: string }).role === 'analyst')).toBe(true);
    // What was refused stays, to be corrected
    expect(field).toHaveValue('not-an-address\nhere@example.org');
    expect(screen.getByRole('alert')).toHaveTextContent('here@example.org already has an account here.');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid email address.');
  });

  it('reads addresses as people paste them, each once', () => {
    expect(emailsIn('a@x.org\n\n b@x.org ;A@x.org, "C D" <c@x.org>')).toEqual(['a@x.org', 'b@x.org', 'c@x.org']);
    expect(emailsIn('a@x.org b@x.org')).toEqual(['a@x.org', 'b@x.org']);
    expect(emailsIn('just words')).toEqual(['just words']);
    expect(emailsIn(' \n')).toEqual([]);
  });

  it('says who was invited and is not here yet, and makes a new link in place of one that was lost or ran out', async () => {
    serve([person('u1', 'ada', { role: 'admin' })], [invite('grace@example.org', { role: 'analyst' }), invite('late@example.org', { status: 'expired' })]);
    show();
    const waiting = (await screen.findByRole('heading', { name: 'Invited, not here yet' })).closest('section')!;
    expect(waiting).toHaveTextContent(/grace@example.org as an analystInvited .* by ada\. The link works until/);
    expect(waiting).toHaveTextContent(/late@example.org as a viewerInvited .* by ada\. The link ran out/);
    fireEvent.click(within(waiting).getByRole('button', { name: 'Make a new link for late@example.org' }));
    expect(await screen.findByText('A link for late@example.org to join as a viewer')).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/invites', method: 'POST', body: { email: 'late@example.org', role: 'viewer' } }]);
    fireEvent.click(within(waiting).getByRole('button', { name: 'Withdraw the invitation for grace@example.org' }));
    fireEvent.click(within(waiting).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/invites/i-grace%40example.org', method: 'DELETE' }));
  });
});

describe('a person', () => {
  it('is said on one line: what they may do, and whether they are in', async () => {
    serve([person('u1', 'ada', { role: 'admin', sessions: 1 }), person('u2', 'grace', { sessions: 2, apiKeys: 1 }), person('u3', 'linus', { status: 'disabled' }), person('u4', 'sam', { authMethod: 'sso', ssoProvider: 'okta', lastSignInAt: AT })]);
    show();
    expect(await screen.findByTestId('person-grace')).toHaveTextContent(/grace@example.org.*Viewer.*signed in on 2 browsers · 1 API key/);
    expect(screen.getByTestId('person-linus')).toHaveTextContent(/disabled.*cannot sign in/);
    expect(screen.getByTestId('person-sam')).toHaveTextContent(/okta.*last signed in/);
    expect(screen.queryByLabelText(/^Find a person/)).not.toBeInTheDocument();
    // Nothing is asked about anyone until their row is opened
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/access'))).toBe(false);
  });

  it('opened, shows each browser, agent and key, and ends one of each', async () => {
    serve([person('u1', 'ada', { role: 'admin' }), person('u2', 'grace', { sessions: 1, apiKeys: 1 })]);
    show();
    const grace = await openPerson('grace');
    expect(await grace.findByText(/203\.0\.113\.9 · signed in .* by a link to a new password/)).toBeInTheDocument();
    fireEvent.click(grace.getByRole('button', { name: 'Sign out curl 8.1 from 203.0.113.9' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/auth/sessions/s1', method: 'DELETE' }));
    fireEvent.click(grace.getByRole('button', { name: 'Revoke API key ci' }));
    fireEvent.click(grace.getByRole('button', { name: 'Revoke ci' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/api-keys/k1', method: 'DELETE' }));
    fireEvent.click(grace.getByRole('button', { name: 'End Claude Code' }));
    fireEvent.click(grace.getByRole('button', { name: 'End Claude Code' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/agents/a1', method: 'DELETE' }));
    fireEvent.click(grace.getByRole('button', { name: 'Sign out everywhere' }));
    fireEvent.click(grace.getByRole('button', { name: 'Sign grace out' }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/v1/users/u2/sessions', method: 'DELETE' }));
  });

  it('is given a role only after the page says what it allows', async () => {
    serve([person('u1', 'ada', { role: 'admin' }), person('u2', 'grace')]);
    show();
    const grace = await openPerson('grace');
    const select = grace.getByLabelText(/Role of grace/);
    fireEvent.change(select, { target: { value: 'admin' } });
    const ask = grace.getByRole('group', { name: 'Make grace an admin' });
    expect(ask).toHaveTextContent(/people, invitations, single sign-on, every API key/);
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep viewer' }));
    expect(select).toHaveValue('viewer');
    expect(sent).toEqual([]);
    fireEvent.change(select, { target: { value: 'analyst' } });
    fireEvent.click(grace.getByRole('button', { name: 'Make grace an analyst' }));
    expect(await grace.findByText('grace is now an analyst.')).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/users/u2', method: 'PUT', body: { role: 'analyst' } }]);
  });

  it('gets a link to a new password, never a password; one who signs in through single sign-on has none', async () => {
    serve([person('u1', 'ada', { role: 'admin' }), person('u2', 'grace'), person('u4', 'sam', { authMethod: 'sso', ssoProvider: 'okta' })]);
    show();
    const grace = await openPerson('grace');
    fireEvent.click(grace.getByRole('button', { name: 'Link to a new password' }));
    expect(await grace.findByText('A link for grace to choose a new password')).toBeInTheDocument();
    expect(grace.getByText(`${window.location.origin}/link#token-to-a-password`)).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    const sam = await openPerson('sam');
    expect(sam.queryByRole('button', { name: 'Link to a new password' })).not.toBeInTheDocument();
    expect(sam.getByText(/signs in through okta: there is no password here/)).toBeInTheDocument();
  });

  it('is disabled or deleted after it is said what that does; you are neither, here', async () => {
    serve([person('u1', 'ada', { role: 'admin' }), person('u2', 'grace')]);
    show();
    const grace = await openPerson('grace');
    fireEvent.click(grace.getByRole('button', { name: 'Disable grace' }));
    expect(grace.getByText(/grace cannot sign in, and their sessions, API keys and agents stop working/)).toBeInTheDocument();
    expect(sent).toEqual([]);
    fireEvent.click(grace.getByRole('button', { name: 'Disable account' }));
    expect(await grace.findByText('grace is disabled.')).toBeInTheDocument();
    fireEvent.click(grace.getByRole('button', { name: 'Delete grace' }));
    expect(grace.getByText(/To keep the account, disable it instead/)).toBeInTheDocument();
    fireEvent.click(grace.getByRole('button', { name: 'Delete account' }));
    await waitFor(() => expect(sent.map((r) => [r.method, r.url])).toEqual([['PUT', '/api/v1/users/u2'], ['DELETE', '/api/v1/users/u2']]));
    const ada = await openPerson('ada');
    expect(ada.getByRole('link', { name: 'Your account' })).toHaveAttribute('href', '/account');
    expect(ada.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is found by name, address or role once there are many', async () => {
    serve([person('u1', 'ada', { role: 'admin' }), ...Array.from({ length: 11 }, (_, i) => person(`p${i}`, `person${i}`, { role: i === 3 ? 'analyst' : 'viewer' }))]);
    show();
    const find = await screen.findByLabelText('Find a person among 12 accounts');
    fireEvent.change(find, { target: { value: 'analyst' } });
    expect(screen.getAllByTestId(/^person-/)).toHaveLength(1);
    fireEvent.change(find, { target: { value: 'nobody' } });
    expect(screen.getByText('Nobody here is called that.')).toBeInTheDocument();
  });
});
