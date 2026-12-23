/**
 * The address the tests' Next.js navigation reports (next/navigation is
 * replaced in setup.tsx: there is no Next router in jsdom). `goTo` sets the
 * path, its query and the dynamic segments, as Next would: `[project]`, and
 * the `[id]` of a page of one thing (`/projects/<slug>/findings/<id>`).
 */

import { vi } from 'vitest';

export const nav = {
  pathname: '/',
  search: new URLSearchParams(),
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
};

export function goTo(path: string): void {
  const [pathname, query = ''] = path.split('?');
  nav.pathname = pathname!;
  nav.search = new URLSearchParams(query);
  const [, project, id] = /^\/projects\/([^/]+)(?:\/[^/]+\/([^/]+))?/.exec(pathname!) ?? [];
  nav.params = { ...(project ? { project } : {}), ...(id ? { id } : {}) };
}

export function resetNavigation(): void {
  goTo('/');
  nav.push = vi.fn();
  nav.replace = vi.fn();
}
