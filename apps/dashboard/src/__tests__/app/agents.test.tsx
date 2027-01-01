/** Agents: the address one is given, the page where its person answers it, and those that act for a person. Only fetch is replaced. */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentsPage from '@/app/agents/page';
import ConnectPage from '@/app/connect/page';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { PRODUCT } from '@/lib/product';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'admin' }, loading: false, logout: vi.fn() }) }));

const AGENT = { id: 'a1', name: 'Claude Code', site: 'claude.ai', role: 'analyst', createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: null };
const ASKING = { name: 'Claude Code', site: 'claude.ai', answered_at: { kind: 'computer', name: 'localhost' }, roles: ['viewer', 'analyst', 'admin'] };
const ASKS = { response_type: 'code', client_id: 'https://claude.ai/x', redirect_uri: 'http://localhost:1/callback', code_challenge: 'c', code_challenge_method: 'S256', resource: 'https://app.example.test/mcp', state: 's' };

let requests: Array<{ url: string; method: string; body: unknown }> = [];
function serve(answers: Record<string, () => Response>) {
  requests = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    requests.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return Promise.resolve((answers[`${method} ${String(url)}`] ?? (() => jsonResponse({ data: { id: 'u1', username: 'ana', role: 'admin' } })))());
  });
}

describe('the page of agents', () => {
  it('gives each agent the address of this dashboard, in the form that agent takes', async () => {
    serve({ 'GET /api/v1/agents': () => jsonResponse({ data: [] }) });
    render(<ProjectsProvider><AgentsPage /></ProjectsProvider>);
    const address = `${window.location.origin}/mcp`;
    expect(screen.getByLabelText('For Claude Code').textContent).toBe(`claude mcp add --transport http ${PRODUCT.id} ${address}`);
    fireEvent.click(screen.getByRole('button', { name: 'Cursor' }));
    expect(screen.getByRole('button', { name: 'Cursor' })).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(screen.getByLabelText('For Cursor').textContent!)).toEqual({ mcpServers: { [PRODUCT.id]: { url: address } } });
    // An editor that has an address for it is opened with the server filled in: Cursor takes base64, VS Code the text itself
    const cursor = new URL(screen.getByRole('link', { name: 'Add to Cursor' }).getAttribute('href')!);
    expect([cursor.protocol, cursor.host, cursor.pathname, cursor.searchParams.get('name')]).toEqual(['cursor:', 'anysphere.cursor-deeplink', '/mcp/install', PRODUCT.id]);
    expect(JSON.parse(atob(cursor.searchParams.get('config')!))).toEqual({ url: address });
    fireEvent.click(screen.getByRole('button', { name: 'VS Code' }));
    const [before, server] = screen.getByRole('link', { name: 'Add to VS Code' }).getAttribute('href')!.split('?');
    expect([before, JSON.parse(decodeURIComponent(server!))]).toEqual(['vscode:mcp/install', { name: PRODUCT.id, type: 'http', url: address }]);
    fireEvent.click(screen.getByRole('button', { name: 'Codex' }));
    expect(screen.getByLabelText('For Codex').textContent).toBe(`[mcp_servers.${PRODUCT.id}]\nurl = "${address}"`);
    expect(screen.queryByRole('link', { name: /^Add to/ })).toBeNull();
    expect(await screen.findByText('None acts for you yet.')).toBeInTheDocument();
  });

  it('gives the lines that install the command line from this address, sign it in here and give it to an agent', async () => {
    serve({ 'GET /api/v1/agents': () => jsonResponse({ data: [] }) });
    render(<ProjectsProvider><AgentsPage /></ProjectsProvider>);
    const { origin } = window.location;
    expect(screen.getByLabelText(/^In a terminal, install it/).textContent).toBe(`curl -fsSL ${origin}/install.sh | sh`);
    expect(screen.getByLabelText(/^Sign in to this server/).textContent).toBe(`${PRODUCT.command} login ${origin}`);
    expect(screen.getByLabelText(/^Give it to an agent/).textContent).toBe(`claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp`);
    fireEvent.click(screen.getByRole('button', { name: 'Windows' }));
    expect(screen.getByLabelText(/^In PowerShell, install it/).textContent).toBe(`irm ${origin}/install.ps1 | iex`);
    expect(await screen.findByText('None acts for you yet.')).toBeInTheDocument();
  });

  it('lists those that act for you with what each may do, and ends one once that is confirmed', async () => {
    let ended = false;
    serve({
      'GET /api/v1/agents': () => jsonResponse({ data: ended ? [] : [AGENT] }),
      'DELETE /api/v1/agents/a1': () => { ended = true; return new Response(null, { status: 204 }); },
    });
    render(<ProjectsProvider><AgentsPage /></ProjectsProvider>);
    const row = (await screen.findByText('Read and decide')).closest('li')!;
    expect(row).toHaveTextContent(/claude\.ai · connected .* · last used never/);
    fireEvent.click(within(row).getByRole('button', { name: 'End Claude Code' }));
    expect(requests.some((r) => r.method === 'DELETE')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'End Claude Code' }));
    expect(await screen.findByText('Claude Code is let in no more.')).toBeInTheDocument();
    expect(await screen.findByText('None acts for you yet.')).toBeInTheDocument();
  });
});

describe('an agent asks', () => {
  const goes = vi.fn();
  beforeEach(() => {
    goes.mockReset();
    vi.stubGlobal('location', { ...window.location, assign: goes });
    goTo(`/connect?${new URLSearchParams(ASKS).toString()}`);
  });

  it('says who asks and where the answer goes, and lets it decide but not administer unless told to', async () => {
    serve({ 'POST /api/v1/agents/asking': () => jsonResponse({ data: ASKING }), 'POST /api/v1/agents': () => jsonResponse({ data: { goes_to: 'http://localhost:1/callback?code=c' } }) });
    render(<ConnectPage />);
    expect(await screen.findByRole('heading', { name: 'Let Claude Code act for you?' })).toBeInTheDocument();
    expect(requests.find((r) => r.url.endsWith('/asking'))!.body).toEqual(ASKS);
    expect(screen.getByText('claude.ai')).toBeInTheDocument();
    expect(screen.getByText('a program on this computer')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Read and decide' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Read', description: /It changes nothing/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
    await waitFor(() => expect(goes).toHaveBeenCalledWith('http://localhost:1/callback?code=c'));
    expect(requests.at(-1)!.body).toEqual({ ...ASKS, role: 'viewer' });
    // A program that opens addresses of its own leaves the page where it is: it says what is left to do
    expect(screen.getByRole('status')).toHaveTextContent('Claude Code may act for you');
  });

  it('takes a no, and says when a program only claims its name', async () => {
    serve({
      'POST /api/v1/agents/asking': () => jsonResponse({ data: { ...ASKING, name: 'Some agent', site: null, answered_at: { kind: 'computer', name: 'cursor' }, roles: ['viewer'] } }),
      'POST /api/v1/agents': () => jsonResponse({ data: { goes_to: 'cursor://x?error=access_denied' } }),
    });
    render(<ConnectPage />);
    expect(await screen.findByText(/The name is what it calls itself\./)).toBeInTheDocument();
    expect(screen.getByText('the program on this computer that opens cursor: addresses')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Read' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Do not allow' }));
    await waitFor(() => expect(goes).toHaveBeenCalledWith('cursor://x?error=access_denied'));
    expect(requests.at(-1)!.body).toMatchObject({ role: null });
    expect(screen.getByRole('status')).toHaveTextContent('Some agent may not act for you');
  });

  it('shows why one cannot be allowed, and asks nothing when nobody does', async () => {
    serve({ 'POST /api/v1/agents/asking': () => jsonResponse({ error: 'Bad Request', message: 'It asks for https://evil.example.test/mcp, which is not this server.', code: 'AGENT_REFUSED' }, 400) });
    const { unmount } = render(<ConnectPage />);
    expect(await screen.findByText(/which is not this server/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    unmount();
    goTo('/connect');
    render(<ConnectPage />);
    expect(screen.getByText('Nothing asks here')).toBeInTheDocument();
  });
});
