/**
 * @module Old addresses
 *
 * Before the workspace and project levels, a project's pages lived at the
 * top (`/findings`, `/timeline`…) and showed whichever project was chosen.
 * Bookmarks and shared links keep working: they open the same page of the
 * last project the person opened (a cookie), or the projects list.
 */

/** Old top-level page → its place under `/projects/<slug>` (with the tab it became). */
const MOVED: Record<string, { to: string; tab?: string }> = {
  '/findings': { to: '/findings' },
  '/opportunities': { to: '/opportunities' },
  '/system-map': { to: '/system-map' },
  '/search': { to: '/system-map', tab: 'search' },
  '/health': { to: '/health' },
  '/analytics': { to: '/health', tab: 'runs' },
  '/timeline': { to: '/history' },
  '/comparisons': { to: '/history', tab: 'compare' },
  '/snapshots': { to: '/history', tab: 'snapshots' },
  '/reports': { to: '/reports' },
  '/production': { to: '/production' },
};

/**
 * Where an old address goes now, or null when it is not an old address.
 * `lastProject` is the slug of the last project opened, if any.
 */
export function legacyRedirect(pathname: string, search: string, lastProject: string | null | undefined): string | null {
  if (pathname === '/projects') return `/${search}`;
  const base = Object.keys(MOVED).find((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!base) return null;
  if (!lastProject || !/^[a-z0-9][a-z0-9-]*$/.test(lastProject)) return '/';
  const moved = MOVED[base]!;
  const rest = pathname.slice(base.length); // a record's id (/findings/<id>) stays
  const params = new URLSearchParams(search);
  if (moved.tab) params.set('tab', moved.tab);
  const qs = params.toString();
  return `/projects/${lastProject}${moved.to}${rest}${qs ? `?${qs}` : ''}`;
}
