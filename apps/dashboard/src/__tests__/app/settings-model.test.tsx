/**
 * Workspace settings choose the language model everything asks: an admin
 * says whose, gives its key, and the provider's own list shows that the key
 * is taken before anything is kept. Only fetch (the network) is replaced,
 * and answers as `/api/v1/model` does.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SettingsPage from '../../app/settings/page';
import { ChooseAModel } from '@/components/model';
import { readAssistant } from '@/hooks/useAssistant';
import type { ModelAsked, ModelInUse } from '@/lib/api';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

const role = vi.hoisted(() => ({ current: 'admin' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: role.current }, loading: false }) }));

const PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic', needs_key: true, needs_address: false, keys_at: 'https://platform.claude.com/settings/keys' },
  { id: 'ollama', name: 'Ollama, on this computer', needs_key: false, needs_address: false, keys_at: null },
  { id: 'compatible', name: 'Another', needs_key: true, needs_address: true, keys_at: null },
];
const TAKEN = 'a-key-of-theirs';
let inUse: ModelInUse | null = null;
let sent: Array<{ what: string; body: unknown }> = [];

function serve(): void {
  sent = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as ModelAsked & { model?: string } : null;
    if (u.startsWith('/api/v1/model') && method !== 'GET') sent.push({ what: `${method} ${u}`, body });
    if (u === '/api/v1/model/offers') {
      return Promise.resolve(body?.provider === 'anthropic' && body.key !== undefined && body.key !== TAKEN
        ? jsonResponse({ error: 'Bad Request', message: 'Anthropic does not take this key. Copy it again, whole.', code: 'MODEL_KEY' }, 400)
        : body?.provider === 'compatible'
          ? jsonResponse({ data: { models: [{ id: 'one/a', name: 'A' }, { id: 'two/b', name: 'B' }], usual: null } })
          : jsonResponse({ data: { models: [{ id: 'small', name: 'The small one' }, { id: 'large', name: 'The large one' }], usual: 'large' } }));
    }
    if (u === '/api/v1/model' && method === 'PUT') {
      const from = PROVIDERS.find((p) => p.id === body!.provider)!;
      inUse = { provider: { id: from.id, name: from.name }, name: body!.model!, base_url: body!.base_url ?? null, has_key: body!.key !== undefined, from: 'saved', saved_by: 'ada', saved_at: '2027-01-01T10:00:00.000Z' };
      return Promise.resolve(jsonResponse({ data: inUse }));
    }
    if (u === '/api/v1/model' && method === 'DELETE') {
      inUse = null;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (u === '/api/v1/model') return Promise.resolve(jsonResponse({ data: { in_use: inUse, providers: PROVIDERS } }));
    if (u === '/api/v1/ask') return Promise.resolve(jsonResponse({ data: { answers: inUse !== null, not: inUse ? null : 'NO_MODEL', model: inUse?.name ?? null, provider: inUse?.provider.id ?? null } }));
    return Promise.resolve(answerProjects(u) ?? jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const section = async () => within((await screen.findByRole('heading', { name: 'Language model' })).closest('section')!);

beforeEach(() => {
  role.current = 'admin';
  inUse = null;
  goTo('/settings');
  serve();
});

describe('Workspace settings: the language model', () => {
  it('is chosen from what the key opens, and nothing is kept before that', async () => {
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = await section();
    expect(await s.findByRole('radio', { name: 'Anthropic' })).toBeChecked();
    expect(s.getByRole('link', { name: 'Get a key from Anthropic' })).toHaveAttribute('href', 'https://platform.claude.com/settings/keys');

    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByRole('alert')).toHaveTextContent('Paste a key of Anthropic.');
    expect(sent).toEqual([]);

    fireEvent.change(s.getByLabelText('Key'), { target: { value: 'half-a-key' } });
    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByText('Anthropic does not take this key. Copy it again, whole.')).toBeInTheDocument();

    fireEvent.change(s.getByLabelText('Key'), { target: { value: TAKEN } });
    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByText('Anthropic takes the key.')).toBeInTheDocument();
    expect(s.getByLabelText('Model')).toHaveValue('large');
    fireEvent.change(s.getByLabelText('Model'), { target: { value: 'small' } });
    fireEvent.click(s.getByRole('button', { name: 'Use this model' }));

    expect(await s.findByText('small is asked from now on.')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ what: 'PUT /api/v1/model', body: { provider: 'anthropic', key: TAKEN, model: 'small' } });
    expect(await s.findByText(/Its key is stored encrypted and never shown\./)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(TAKEN);
  });

  it('asks no key of one that runs on this computer, and an address of one it does not know', async () => {
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = await section();
    fireEvent.click(await s.findByRole('radio', { name: 'Ollama, on this computer' }));
    expect(s.queryByLabelText('Key')).not.toBeInTheDocument();
    fireEvent.click(s.getByRole('button', { name: 'See its models' }));
    expect(await s.findByText('Ollama answers.')).toBeInTheDocument();

    fireEvent.click(s.getByRole('radio', { name: 'Another' }));
    expect(s.queryByLabelText('Model')).not.toBeInTheDocument();
    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByRole('alert')).toHaveTextContent('Give the address of its API.');

    // Many makers' models are under the name of each, and none is taken for the person
    fireEvent.change(s.getByLabelText(/^Address of its API/), { target: { value: 'https://models.example.com/v1' } });
    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByLabelText('Model')).toHaveValue('');
    expect(s.getByRole('option', { name: 'Choose one of 2' })).toBeInTheDocument();
    expect(s.getAllByRole('group').map((g) => g.getAttribute('label')).filter(Boolean)).toEqual(['one', 'two']);
  });

  it('is changed with the key that is saved, and forgotten with it', async () => {
    inUse = { provider: { id: 'anthropic', name: 'Anthropic' }, name: 'large', base_url: null, has_key: true, from: 'saved', saved_by: 'ada', saved_at: '2027-01-01T10:00:00.000Z' };
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = await section();
    fireEvent.click(await s.findByRole('button', { name: 'Change' }));
    fireEvent.click(s.getByRole('button', { name: 'Check the key' }));
    expect(await s.findByLabelText('Model')).toBeInTheDocument();
    expect(sent).toEqual([{ what: 'POST /api/v1/model/offers', body: { provider: 'anthropic' } }]);
    fireEvent.click(s.getByRole('button', { name: 'Use this model' }));
    await waitFor(() => expect(s.queryByLabelText('Model')).not.toBeInTheDocument());

    fireEvent.click(await s.findByRole('button', { name: 'Forget this model' }));
    fireEvent.click(await s.findByRole('button', { name: 'Forget it' }));
    expect(await s.findByText('Forgotten, and its key with it.')).toBeInTheDocument();
    expect(inUse).toBeNull();
    expect(await s.findByRole('button', { name: 'Check the key' })).toBeInTheDocument();
  });

  it('is not changed here where the server\'s environment names it', async () => {
    inUse = { provider: { id: 'anthropic', name: 'Anthropic' }, name: 'large', base_url: null, has_key: true, from: 'environment', saved_by: null, saved_at: null };
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = await section();
    expect(await s.findByText(/and changed there\./)).toBeInTheDocument();
    expect(s.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
    expect(s.queryByRole('button', { name: 'Check the key' })).not.toBeInTheDocument();
  });
});

describe('where a model would do something and none is chosen', () => {
  it('says so to an admin, with the way to it, and to nobody else', async () => {
    await readAssistant();
    const { rerender } = render(<ChooseAModel does="A fix is written for you." />);
    expect(await screen.findByTestId('choose-a-model')).toHaveTextContent('Choose a language model, if you like: a fix is written for you.');
    expect(screen.getByRole('link', { name: 'Choose a language model' })).toHaveAttribute('href', '/settings#model');
    role.current = 'viewer';
    rerender(<ChooseAModel does="A fix is written for you." />);
    expect(screen.queryByTestId('choose-a-model')).not.toBeInTheDocument();
  });
});
