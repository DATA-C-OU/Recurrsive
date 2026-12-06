/**
 * @module Project scope
 *
 * The dashboard has two levels: the workspace (everything on this server:
 * projects, schedules, rules, people, integrations) and a project (one
 * repository and branch), whose pages live under `/projects/<slug>/…`.
 *
 * The project comes from the address, nowhere else: the project layout sets
 * the scope from its URL segment before its pages render, and every API call
 * made while it is set carries `?project=<slug>`. Workspace pages run with no
 * scope. Nothing switches the project behind the person's back.
 */

let scope: string | null = null;
const listeners = new Set<() => void>();

/** The project (slug or id) the pages being shown belong to, or null on workspace pages. */
export function getProjectScope(): string | null {
  return scope;
}

/** Set by the project layout from its URL segment; null when it unmounts. */
export function setProjectScope(ref: string | null): void {
  if (ref === scope) return;
  scope = ref;
  for (const listener of listeners) listener();
}

export function subscribeToProjectScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Add `project=<slug>` to an API path while a project's pages are shown. */
export function withProject(path: string): string {
  if (!scope || !path.startsWith('/api/v1/') || /[?&]project=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(scope)}`;
}

/** Cookie holding the last project opened, so an old address (`/findings`) can open it again. */
export const LAST_PROJECT_COOKIE = 'recurrsive_project';

/** Remember the project just opened (read by the route gate for old addresses). */
export function rememberProject(slug: string): void {
  try {
    document.cookie = `${LAST_PROJECT_COOKIE}=${encodeURIComponent(slug)}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // cookies unavailable: old addresses open the project list instead
  }
}

/** The project segment of a dashboard path (`/projects/<ref>/…`), or null on workspace pages. */
export function projectRefOf(pathname: string | null | undefined): string | null {
  const m = /^\/projects\/([^/?#]+)/.exec(pathname ?? '');
  return m ? decodeURIComponent(m[1]!) : null;
}

/** The address of a page of a project: `projectPath('my-app', '/findings')`. */
export function projectPath(ref: string, sub = ''): string {
  return `/projects/${encodeURIComponent(ref)}${sub}`;
}
