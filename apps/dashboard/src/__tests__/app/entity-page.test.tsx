/**
 * One entity of the system map: what it is connected to, a kind at a time,
 * each named and linked, with the rest of a longer kind a page away. Only
 * fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import EntityPage from '../../app/projects/[project]/system-map/[id]/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const DB = { id: 'db', type: 'file', name: 'db.ts', qualified_name: 'src/db.ts', properties: { lines: 740 }, source_location: { file: 'src/db.ts' } };
const user = (n: number) => ({ id: `u${n}`, type: 'file', name: `user-${n}.ts`, qualified_name: `src/users/user-${n}.ts` });
const connection = (entity: { id: string }) => ({ relationship: { id: `r-${entity.id}`, type: 'imports', source_id: entity.id, target_id: 'db' }, entity });
const importers = (offset: number, limit: number, total: number) => ({
  direction: 'in', type: 'imports', label: 'Imported by', total,
  connections: Array.from({ length: Math.min(limit, total - offset) }, (_, i) => connection(user(offset + i + 1))),
});
const holds = { direction: 'out', type: 'contains', label: 'Contains', total: 1, connections: [connection({ id: 'open', type: 'function', name: 'open', qualified_name: 'src/db.ts#open' } as { id: string })] };

const asked: string[] = [];

function serve(connections: unknown[], total = 0) {
  asked.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    asked.push(u);
    if (u.startsWith('/api/v1/graph/entities/db/connections')) {
      const q = new URL(u, 'http://x').searchParams;
      return Promise.resolve(jsonResponse({ data: [importers(Number(q.get('offset')), Number(q.get('limit')), total)] }));
    }
    if (u.startsWith('/api/v1/graph/entities/db')) return Promise.resolve(jsonResponse({ data: { entity: DB, connections } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

describe('an entity of the system map', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('lists what it is connected to a kind at a time, each named and linked to its own page', async () => {
    serve([holds, importers(0, 20, 1307)], 1307);
    renderProjectPage(<EntityPage />, '/system-map/db');
    const used = await screen.findByRole('list', { name: 'Imported by' });
    expect(within(used).getAllByRole('link')).toHaveLength(20);
    expect(within(used).getByRole('link', { name: /user-1\.ts/ })).toHaveAttribute('href', `/projects/${PROJECT.slug}/system-map/u1`);
    // its path is written whole, in pieces that wrap after a slash
    expect(within(used).getAllByRole('link')[0]!.querySelector('code')).toHaveTextContent('src/users/user-1.ts');
    expect(screen.getByRole('heading', { name: 'Imported by (1,307)' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Contains' })).getAllByRole('link')).toHaveLength(1);
    // The kinds are named at the top, each a link to its list
    expect(within(screen.getByRole('navigation', { name: 'On this page' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Contains (1)', 'Imported by (1,307)']);
    // What the rules found where it lies is one link away: the Findings page, asked for its file
    expect(screen.getByTestId('findings-there')).toHaveAttribute('href', `/projects/${PROJECT.slug}/findings?path=src%2Fdb.ts`);
    expect(screen.getByTestId('findings-there')).toHaveTextContent('What the rules found in src/db.ts');
    // One request for the page: nothing is read that is not shown
    expect(asked.filter((u) => u.startsWith('/api/v1/graph'))).toHaveLength(1);
    // A kind that is all here has no pages
    expect(screen.queryByRole('navigation', { name: 'Contains: pages' })).toBeNull();
  });

  it('reads the rest of a longer kind a page at a time, and back', async () => {
    serve([importers(0, 20, 45)], 45);
    renderProjectPage(<EntityPage />, '/system-map/db');
    const pages = () => screen.getByRole('navigation', { name: 'Imported by: pages' });
    await screen.findAllByText('user-1.ts');
    expect(pages()).toHaveTextContent('1–20 of 45');
    expect(within(pages()).getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(within(pages()).getByRole('button', { name: 'Next' }));
    expect((await screen.findAllByText('user-21.ts')).length).toBeGreaterThan(0);
    expect(asked.at(-1)).toMatch(/\/connections\?direction=in&type=imports&limit=20&offset=20/);
    fireEvent.click(within(pages()).getByRole('button', { name: 'Next' }));
    expect((await screen.findAllByText('user-45.ts')).length).toBeGreaterThan(0);
    expect(pages()).toHaveTextContent('41–45 of 45');
    expect(within(pages()).getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.click(within(pages()).getByRole('button', { name: 'Previous' }));
    fireEvent.click(within(pages()).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(screen.getAllByText('user-1.ts').length).toBeGreaterThan(0));
  });

  it('says when nothing is connected to it', async () => {
    serve([]);
    renderProjectPage(<EntityPage />, '/system-map/db');
    expect(await screen.findByText('Nothing in the graph is connected to it.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull();
  });
});
