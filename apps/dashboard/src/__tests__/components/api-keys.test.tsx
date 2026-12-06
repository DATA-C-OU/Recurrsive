/**
 * API keys in the dashboard: each person creates their own under Your
 * account (with an expiry; the key shown once) and revokes it after
 * confirming; an admin sees every key with its owner. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkspaceApiKeys, YourApiKeys } from '../../components/api-keys';
import { jsonResponse } from '../fixtures';

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
const KEY = { id: 'k1', name: 'CI', userId: 'u1', owner: 'ana', role: 'analyst', createdAt: '2026-12-01T00:00:00.000Z', lastUsedAt: null, expiresAt: '2027-03-01T00:00:00.000Z' };

let requests: Array<{ url: string; method: string; body: unknown }> = [];
function serve(list: unknown[]) {
  requests = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    requests.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === 'POST') return Promise.resolve(jsonResponse({ data: { id: 'k2', key: 'rk_secret', info: { ...KEY, id: 'k2', name: 'my editor' } } }, 201));
    if (method === 'DELETE') return Promise.resolve(jsonResponse({ data: { id: 'k1' } }));
    return Promise.resolve(jsonResponse({ data: list, total: list.length }));
  });
}

describe('Your API keys', () => {
  beforeEach(() => serve([KEY]));

  it('creates a key that expires (90 days unless chosen otherwise) and shows it once', async () => {
    render(<YourApiKeys />);
    expect(await screen.findByText('CI')).toBeInTheDocument();
    expect(requests[0]!.url).toBe('/api/v1/api-keys');
    expect(screen.getByLabelText('Expires after')).toHaveValue('90');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'my editor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));
    expect(await screen.findByText('rk_secret')).toBeInTheDocument();
    const post = requests.find((r) => r.method === 'POST')!.body as { name: string; expiresAt: string };
    expect(post.name).toBe('my editor');
    const days = (Date.parse(post.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);
  });

  it('sends no expiry only when "No expiry" is chosen', async () => {
    render(<YourApiKeys />);
    await screen.findByText('CI');
    fireEvent.change(screen.getByLabelText('Expires after'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'forever' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));
    await waitFor(() => expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ name: 'forever', expiresAt: null }));
  });

  it('revokes only after confirming', async () => {
    render(<YourApiKeys />);
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke API key CI' }));
    expect(requests.some((r) => r.method === 'DELETE')).toBe(false);
    expect(screen.getByText('Whatever uses it stops working.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke CI' }));
    await waitFor(() => expect(requests.some((r) => r.method === 'DELETE' && r.url === '/api/v1/api-keys/k1')).toBe(true));
  });
});

describe("the workspace's API keys (admin)", () => {
  it('lists every key with its owner', async () => {
    serve([KEY]);
    render(<WorkspaceApiKeys />);
    expect(await screen.findByText(/^ana · created/)).toBeInTheDocument();
    expect(requests[0]!.url).toBe('/api/v1/api-keys?all=true');
    expect(screen.queryByRole('button', { name: 'Create key' })).not.toBeInTheDocument();
  });
});
