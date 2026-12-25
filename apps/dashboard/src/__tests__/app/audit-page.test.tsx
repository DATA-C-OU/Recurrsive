/**
 * Audit trail: the changes by default, each a sentence naming who did it and
 * how it ended; a person chosen narrows it on the server. Only fetch (the
 * network) is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AuditPage from '../../app/audit/page';
import { ProjectsProvider } from '@/lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'admin' }, loading: false }) }));

const EVENT = { id: 'e1', timestamp: '2026-12-12T09:00:00.000Z', method: 'DELETE', url: '/api/v1/projects/p1', statusCode: 403, action: 'admin', duration_ms: 3, ip: '10.0.0.1', userId: 'u2', username: 'grace', role: 'analyst' };

describe('Audit trail page', () => {
  it('lists the changes as sentences, and narrows to a person on the server', async () => {
    const asked: string[] = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation((input: string) => {
      const url = String(input);
      const projects = answerProjects(url);
      if (projects) return Promise.resolve(projects);
      if (url.startsWith('/api/v1/users')) return Promise.resolve(jsonResponse({ data: [{ id: 'u2', username: 'grace', displayName: '' }], total: 1 }));
      asked.push(url);
      return Promise.resolve(jsonResponse({ data: [EVENT], total: 1, limit: 50, offset: 0 }));
    });
    goTo('/audit');
    render(<AuditPage />, { wrapper: ProjectsProvider });
    const list = await screen.findByRole('list', { name: 'Audit events, newest first' });
    expect(await within(list).findByText(/deleted the project WeRhythm \(production\)/)).toBeInTheDocument();
    expect(within(list).getByText(/refused \(403\)/)).toBeInTheDocument();
    expect(asked.find((url) => url.startsWith('/api/v1/audit'))).toBe('/api/v1/audit?kind=changes&limit=50&offset=0');

    fireEvent.change(await screen.findByLabelText('Person'), { target: { value: 'u2' } });
    await vi.waitFor(() => expect(asked.at(-1)).toBe('/api/v1/audit?kind=changes&userId=u2&limit=50&offset=0'));
  });
});
