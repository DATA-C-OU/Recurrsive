/**
 * The system map: a page of the graph's entities with how many there are in
 * all, a search that asks the graph's own search for the closest matches,
 * and the whole graph as a file in each of its formats. Only fetch is
 * replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import SystemMapPage from '../../app/projects/[project]/system-map/page';
import { answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const entity = (n: number, name = `fn${n}`) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'function', name, qualified_name: `src/app.ts:${name}` });
const asked: string[] = [];

/** A graph of `total` functions; a search for "analysis" finds `found` of them. */
function serve(total: number, found: number) {
  asked.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    asked.push(u);
    if (u.startsWith('/api/v1/graph/stats')) {
      return Promise.resolve(jsonResponse({ data: { total_entities: total, total_relationships: 7, entities_by_type: { function: total }, relationships_by_type: { imports: 7 } } }));
    }
    if (u.startsWith('/api/v1/graph/search')) {
      return Promise.resolve(jsonResponse({ data: Array.from({ length: found }, (_, i) => entity(i, `runAnalysis${i}`)), total: found, limit: 100, query: 'analysis' }));
    }
    if (u.startsWith('/api/v1/graph/entities')) {
      return Promise.resolve(jsonResponse({ data: Array.from({ length: Math.min(total, 100) }, (_, i) => entity(i)), total, limit: 100, offset: 0 }));
    }
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

/** Type a query and press Enter. */
function search(box: HTMLElement, query: string): void {
  fireEvent.change(box, { target: { value: query } });
  fireEvent.submit(box.closest('form')!);
}

describe('the system map', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('lists the first entities and says how many there are in all', async () => {
    serve(3143, 0);
    renderProjectPage(<SystemMapPage />, '/system-map');
    expect(await screen.findByText('fn0')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Entities' }).children).toHaveLength(100);
    expect(screen.getByTestId('entities-note')).toHaveTextContent('The first 100 of 3,143 entities. Choose a type or search to narrow them.');
    expect(asked.some((u) => u.startsWith('/api/v1/graph/entities?') && u.includes('limit=100'))).toBe(true);
  });

  it('offers the whole graph as a file of the selected project, in each format, saying what each is for', async () => {
    serve(3, 0);
    renderProjectPage(<SystemMapPage />, '/system-map');
    const json = await screen.findByRole('link', { name: 'JSON' });
    const graphml = screen.getByRole('link', { name: 'GraphML' });
    for (const [link, format] of [[json, 'json'], [graphml, 'graphml']] as const) {
      const href = link.getAttribute('href')!;
      expect(href.startsWith(`/api/v1/graph/export/${format}`), href).toBe(true);
      // The download is the selected project's: the link carries it
      expect(href).toMatch(/[?&]project=/);
      expect(link).toHaveAttribute('download');
    }
    expect(screen.getByText('Every entity and relationship, as the graph holds them.')).toBeInTheDocument();
    expect(screen.getByText(/For tools that draw and query graphs/)).toBeInTheDocument();
  });

  it('says nothing more when every entity is listed', async () => {
    serve(3, 0);
    renderProjectPage(<SystemMapPage />, '/system-map');
    expect(await screen.findByText('fn2')).toBeInTheDocument();
    expect(screen.queryByTestId('entities-note')).toBeNull();
  });

  it('searches with the graph\'s own search, and says when it shows only the closest matches', async () => {
    serve(3143, 100);
    renderProjectPage(<SystemMapPage />, '/system-map');
    await screen.findByText('fn0');
    search(screen.getByRole('searchbox', { name: /Name, path or description contains/ }), 'analysis');
    expect(await screen.findByText('runAnalysis0')).toBeInTheDocument();
    expect(asked.some((u) => u.startsWith('/api/v1/graph/search?') && u.includes('q=analysis') && u.includes('limit=100'))).toBe(true);
    expect(screen.getByTestId('entities-note')).toHaveTextContent('The closest 100 matches. Add to the search to narrow them.');
  });

  it('a search with fewer matches than it lists shows them all, with no note', async () => {
    serve(3143, 2);
    renderProjectPage(<SystemMapPage />, '/system-map');
    await screen.findByText('fn0');
    search(screen.getByRole('searchbox', { name: /Name, path or description contains/ }), 'analysis');
    expect(await screen.findByText('runAnalysis1')).toBeInTheDocument();
    expect(screen.queryByTestId('entities-note')).toBeNull();
  });
});
