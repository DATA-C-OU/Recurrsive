/**
 * Workspace settings show the server's backups to an admin as
 * `GET /api/v1/backups` answers them (when the last one was taken, what is
 * kept and where), take one on request and say what was written, and say
 * what the server said when it could not. Only fetch (the network) is
 * replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import SettingsPage from '../../app/settings/page';
import { ProjectsProvider } from '@/lib/projects-context';
import type { Backup } from '@/lib/api';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

const role = vi.hoisted(() => ({ current: 'admin' }));
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: role.current }, loading: false }) }));

const backup = (name: string, graphs: number, store: Backup['store'] = 'sqlite'): Backup => {
  const files = [...(store === 'sqlite' ? [{ file: 'recurrsive.db', bytes: 14_000_000 }] : []), ...Array.from({ length: graphs }, (_, i) => ({ file: `graphs/g${i}.db`, bytes: 20_000_000 }))];
  return { name, taken_at: `${name.slice(0, 4)}-${name.slice(4, 6)}-${name.slice(6, 11)}:${name.slice(11, 13)}:${name.slice(13, 15)}Z`, store, files, bytes: files.reduce((n, f) => n + f.bytes, 0) };
};

let kept: Backup[] = [];
let posts = 0;
function serve(options: { everyHours?: number; fail?: boolean } = {}) {
  posts = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const u = String(url);
    const projects = answerProjects(u);
    if (projects) return Promise.resolve(projects);
    if (u.startsWith('/api/v1/backups') && init?.method === 'POST') {
      posts++;
      if (options.fail) return Promise.resolve(jsonResponse({ error: 'Conflict', message: 'A backup is being taken. Wait for it to finish.', code: 'BACKUP_IN_PROGRESS' }, 409));
      const taken = backup('20261209T101500Z', 2);
      kept = [taken, ...kept];
      return Promise.resolve(jsonResponse({ data: { ...taken, directory: `/app/data/backups/${taken.name}`, removed: [] } }, 201));
    }
    if (u.startsWith('/api/v1/backups')) return Promise.resolve(jsonResponse({ data: kept, total: kept.length, directory: '/app/data/backups', keep: 7, every_hours: options.everyHours ?? 24 }));
    return Promise.resolve(jsonResponse({ error: 'Internal Server Error', message: 'not under test' }, 500));
  });
}

const section = async () => (await screen.findByRole('heading', { name: 'Backups' })).closest('section')!;

describe('Workspace settings: backups', () => {
  beforeEach(() => {
    role.current = 'admin';
    kept = [];
    goTo('/settings');
  });

  it('says what the server keeps and when the last one was taken, and lists them', async () => {
    kept = [backup('20261208T221933Z', 4), backup('20261207T221900Z', 3, 'postgres')];
    serve();
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = within(await section());
    expect((await s.findByTestId('backup-settings')).textContent).toMatch(/^The server takes one every 24 hours and keeps the newest 7, in \/app\/data\/backups\. Last one: /);
    const rows = s.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('20261208T221933Z');
    expect(rows[0]!.textContent).toContain('The store and 4 system maps');
    expect(rows[1]!.textContent).toContain('No store (PostgreSQL: use pg_dump) and 3 system maps');
  });

  it('takes one on request, says what was written and shows it in the list', async () => {
    serve({ everyHours: 0 });
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = within(await section());
    expect((await s.findByTestId('backup-settings')).textContent).toContain('The server takes none by itself and keeps the newest 7');
    expect(s.getByTestId('backup-settings').textContent).toContain('None has been taken yet.');
    fireEvent.click(s.getByRole('button', { name: 'Back up now' }));
    expect(await s.findByText(/^Backup 20261209T101500Z taken: 3 files, /)).toBeInTheDocument();
    expect(posts).toBe(1);
    expect(await s.findByText('20261209T101500Z')).toBeInTheDocument();
  });

  it('says what the server said when it could not', async () => {
    serve({ fail: true });
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    const s = within(await section());
    fireEvent.click(await s.findByRole('button', { name: 'Back up now' }));
    expect(await s.findByText('A backup is being taken. Wait for it to finish.')).toBeInTheDocument();
  });

  it('is not shown to someone who is not an admin, and nothing is asked of the server for them', async () => {
    role.current = 'analyst';
    serve();
    render(<SettingsPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByRole('heading', { name: 'API server' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Backups' })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/backups'))).toBe(false);
  });
});
