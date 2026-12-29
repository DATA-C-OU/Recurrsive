/**
 * The system map's first tab: the parts of the project, drawn and listed,
 * the circles with the files that close them, and any part opened into its
 * own map at an address of its own. Only fetch is replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import SystemMapPage from '../../app/projects/[project]/system-map/page';
import { answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';
import type { SystemMap } from '@/lib/api';
import { PRODUCT } from '@/lib/product';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const part = (path: string, layer: number, more = {}) => ({ path, layer, files: 12, lines: 340, languages: ['TypeScript'], folders: 2, open: 0, ...more });
const MAP: SystemMap = {
  within: null, unread: 0, circles: [],
  parts: [part('apps/web', 0, { package: '@x/web', open: 2 }), part('apps/api', 0, { package: '@x/api' }), part('packages/core', 1, { package: '@x/core', files: 1 })],
  uses: [{ from: 'apps/web', to: 'packages/core', files: 4, by: [{ file: 'apps/web/a.ts', imports: '@x/core' }] }, { from: 'apps/api', to: 'packages/core', files: 1, by: [{ file: 'apps/api/b.ts', imports: '@x/core' }] }],
};
const asked: string[] = [];

function serve(map: SystemMap) {
  asked.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    asked.push(u);
    return Promise.resolve(jsonResponse(u.startsWith('/api/v1/graph/map') ? { data: map } : { data: [], total: 0 }));
  });
}

describe('the map of a project', () => {
  beforeEach(() => localStorage.clear());

  it('draws the parts, says of the one chosen what it imports and what imports it, and lists them all', async () => {
    serve(MAP);
    renderProjectPage(<SystemMapPage />, '/system-map');
    const drawn = await screen.findByTestId('parts-diagram');
    expect(within(drawn).getAllByRole('button').map((b) => b.textContent)).toEqual(['apps/web12 files, 2 open', 'apps/api12 files', 'packages/core1 file']);
    fireEvent.click(within(drawn).getByRole('button', { name: /core/ }));
    const chosen = screen.getAllByRole('status').find((el) => el.textContent?.includes('packages/core'))!;
    expect(chosen).toHaveTextContent('packages/core 1 file, TypeScript, 340 lines');
    // Each import opens into the files that do it
    expect(within(chosen).getAllByText(/from \d+ files?$/).map((el) => el.closest('summary')!.textContent)).toEqual(['apps/web from 4 files', 'apps/api from 1 file']);
    expect(chosen).toHaveTextContent('apps/web/a.ts imports @x/core');
    expect(chosen).toHaveTextContent('and 3 more files');
    expect(within(chosen).getByRole('link', { name: 'Open this part' })).toHaveAttribute('href', expect.stringMatching(/\/system-map\?within=packages%2Fcore$/));
    expect(within(chosen).getByRole('link', { name: 'Its findings' })).toHaveAttribute('href', expect.stringMatching(/\/findings\?path=packages%2Fcore%2F$/));
    expect(screen.getAllByTestId('part').map((el) => el.querySelector('summary')!.textContent)).toEqual([
      'apps/web12 files, TypeScript · imports 1, imported by 0 · 2 open opportunities', 'apps/api12 files, TypeScript · imports 1, imported by 0', 'packages/core1 file, TypeScript · imports 0, imported by 2',
    ]);
    expect(screen.queryByText(/round in a circle/)).toBeNull();
  });

  it('says which parts are a circle and names the imports that close it', async () => {
    serve({ ...MAP, circles: [['apps/api', 'packages/core']], uses: [...MAP.uses, { from: 'packages/core', to: 'apps/api', files: 1, against: true, by: [{ file: 'packages/core/src/hooks.ts', imports: 'apps/api/src/routes.ts' }] }] });
    renderProjectPage(<SystemMapPage />, '/system-map');
    expect(await screen.findByText('2 parts import each other round in a circle')).toBeInTheDocument();
    fireEvent.click(screen.getByText('The 1 import that closes it'));
    expect(screen.getByRole('list', { name: 'Imports against the order' })).toHaveTextContent('packages/core imports apps/apipackages/core/src/hooks.ts imports apps/api/src/routes.ts');
  });

  it('maps a folder at its own address, with the way back up', async () => {
    serve({ ...MAP, within: 'apps/api', parts: [part('apps/api/src/routes', 0), part('packages/core', 1, { outside: true })], uses: [{ from: 'apps/api/src/routes', to: 'packages/core', files: 1, by: [] }] });
    renderProjectPage(<SystemMapPage />, '/system-map?within=apps%2Fapi');
    const way = await screen.findByRole('navigation', { name: 'Where this map is' });
    expect(asked.some((u) => u.includes('/api/v1/graph/map?within=apps%2Fapi'))).toBe(true);
    expect(way).toHaveTextContent('The whole project / apps / api');
    expect(within(way).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([expect.stringMatching(/\/system-map$/), expect.stringMatching(/\/system-map\?within=apps$/)]);
    expect(screen.getAllByTestId('part')[1]).toHaveTextContent('packages/core outside this folder');
  });

  it('says why there is none, and what is not on it', async () => {
    serve({ ...MAP, parts: [], uses: [], unread: 40 });
    renderProjectPage(<SystemMapPage />, '/system-map');
    expect(await screen.findByText('No map of this project')).toBeInTheDocument();
    serve({ ...MAP, unread: 40 });
    renderProjectPage(<SystemMapPage />, '/system-map');
    expect(await screen.findByText(`40 source files in languages whose imports ${PRODUCT.name} does not read are not on the map.`)).toBeInTheDocument();
  });
});
