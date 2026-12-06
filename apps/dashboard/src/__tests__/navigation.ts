/**
 * The address the tests' Next.js navigation reports (next/navigation is
 * replaced in setup.tsx: there is no Next router in jsdom). `goTo` sets the
 * path, its query and the dynamic `[project]` segment, as Next would.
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
  const m = /^\/projects\/([^/]+)/.exec(pathname!);
  nav.params = m ? { project: m[1]! } : {};
}

export function resetNavigation(): void {
  goTo('/');
  nav.push = vi.fn();
  nav.replace = vi.fn();
}
