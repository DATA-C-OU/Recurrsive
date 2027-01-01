/**
 * Workspace settings: what an admin chooses for every analysis. Each choice
 * is sent only when it changed, and turning kept code off says that what was
 * kept is gone. Only fetch (the network) is replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SettingsPage from '../../app/settings/page';
import type { Role } from '../../lib/auth-context';
import type { EffectiveConfig } from '../../lib/api';
import { answerNoModel, fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { ProjectsProvider } from '@/lib/projects-context';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'admin' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const config = (kept: boolean): EffectiveConfig => ({
  version: '0.5.7', graph: { provider: 'sqlite' }, store: { backend: 'sqlite' }, analyzers: [],
  reasoning: { configured: false, provider: 'anthropic', enabled_by_default: false },
  vulnerabilities: { source: 'osv.dev', lookup_by_default: false },
  code: { kept },
  current: { kept: true, looks_every_minutes: 15 },
  assistant: { enabled: true },
  security: { session_max_age_minutes: 60, rate_limit: null, sso_providers: 0, setup_token_required: true },
  updated_at: null,
});

let kept = true;
const sent: unknown[] = [];

beforeEach(() => {
  kept = true;
  sent.length = 0;
  auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (!String(url).startsWith('/api/v1/config')) return Promise.resolve(answerNoModel(String(url)) ?? jsonResponse({ data: [], total: 0 }));
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as { keep_code?: boolean };
      sent.push(body);
      kept = body.keep_code ?? kept;
      return Promise.resolve(jsonResponse({ data: body }));
    }
    return Promise.resolve(jsonResponse({ data: config(kept) }));
  });
  goTo('/settings');
});

const box = () => screen.findByRole('checkbox', { name: /Keep the lines of code each result points at/ });

describe('Workspace settings: every analysis', () => {
  it('sends only what changed, and says that the code kept until now is deleted', async () => {
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    expect(await box()).toBeChecked();
    const save = screen.getByRole('button', { name: 'Save analysis settings' });
    expect(save).toBeDisabled();
    fireEvent.click(await box());
    fireEvent.click(save);
    expect(await screen.findByText('Saved, and the code kept until now is deleted.')).toBeInTheDocument();
    expect(sent).toEqual([{ keep_code: false }]);
    // What is saved is what is shown: nothing is left to save
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save analysis settings' })).toBeDisabled());
    expect(await box()).not.toBeChecked();
  });

  it('keeps projects current unless an admin turns that off', async () => {
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const current = await screen.findByRole('checkbox', { name: /Look at each project's repository every 15 minutes, and analyze again what is out of date/ });
    expect(current).toBeChecked();
    fireEvent.click(current);
    fireEvent.click(screen.getByRole('button', { name: 'Save analysis settings' }));
    await waitFor(() => expect(sent).toEqual([{ keep_current: false }]));
  });

  it('shows whoever is no admin what is chosen, and lets them change none of it', async () => {
    auth.user = { userId: 'u2', username: 'bo', role: 'analyst' };
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    expect(await box()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save analysis settings' })).toBeNull();
  });
});
