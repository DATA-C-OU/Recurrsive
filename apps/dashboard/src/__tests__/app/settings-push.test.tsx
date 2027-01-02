/**
 * Workspace settings tell an admin how a push reaches this server, in the
 * words of the host their repositories are on: the one most projects are on
 * is there first, each asks for what it asks for, and the secret is shown
 * once. Only fetch (the network) is replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import SettingsPage from '../../app/settings/page';
import type { PushHookInfo } from '@/lib/api';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const ADDRESS = 'https://code.example.com/api/v1/hooks/push';
const OFF: PushHookInfo = {
  configured: false, createdAt: null, createdBy: null, path: '/api/v1/hooks/push', url: ADDRESS,
  hosts: [
    { id: 'github', name: 'GitHub', where: 'In the repository: Settings → Webhooks', enters: [{ field: 'Payload URL', value: '{url}' }, { field: 'Content type', value: 'application/json' }, { field: 'Secret', value: '{secret}' }], projects: 1 },
    { id: 'azure', name: 'Azure DevOps', where: 'In the project: Project settings → Service hooks', enters: [{ field: 'URL', value: '{url}' }, { field: 'Basic authentication password', value: '{secret}' }], projects: 3 },
  ],
};
let hook: PushHookInfo;

function serve(): void {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/v1/push-hook/secret' && init?.method === 'POST') {
      hook = { ...hook, configured: true, createdAt: '2027-01-02T10:00:00.000Z', createdBy: 'ada' };
      return Promise.resolve(jsonResponse({ data: { ...hook, secret: 'shown-once' } }, 201));
    }
    if (u === '/api/v1/push-hook') return Promise.resolve(jsonResponse({ data: hook }));
    if (u === '/api/v1/push-hook/deliveries') return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    return Promise.resolve(answerProjects(u) ?? jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const section = async () => within((await screen.findByRole('heading', { name: 'Re-analyze on push' })).closest('section')!);

beforeEach(() => { hook = OFF; goTo('/settings'); serve(); });

describe('Workspace settings: re-analysis on push', () => {
  it('says what to enter where the repositories are, and the secret once it is made', async () => {
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = await section();
    expect(await s.findByRole('radio', { name: 'Azure DevOps' })).toBeChecked(); // three projects are there, and one on GitHub
    expect(s.getByText('In the project: Project settings → Service hooks')).toBeInTheDocument();
    const fields = () => s.getByTestId('webhook-fields').textContent;
    expect(fields()).toBe(`URL${ADDRESS} Basic authentication passwordThe secret you generate here`);
    expect(s.getByRole('button', { name: 'Copy the address' })).toBeInTheDocument();
    fireEvent.click(s.getByRole('radio', { name: 'GitHub' }));
    expect(fields()).toBe(`Payload URL${ADDRESS} Content typeapplication/jsonSecretThe secret you generate here`);

    fireEvent.click(s.getByRole('button', { name: 'Generate secret and turn on' }));
    expect(await s.findByText('shown-once')).toBeInTheDocument();
    expect(fields()).toBe(`Payload URL${ADDRESS} Content typeapplication/jsonSecretThe secret below`);
  });

  it('says where the address comes from while the server does not know its own', async () => {
    hook = { ...OFF, url: null };
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    expect((await (await section()).findByTestId('webhook-fields')).textContent).toContain("This server's public address, followed by /api/v1/hooks/push. Set PUBLIC_URL on the server to have it shown here");
  });
});
