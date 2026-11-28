/**
 * @module Project selection
 *
 * Which project the dashboard shows. `null` means "the project analysed most
 * recently" (the server's default), so a new analysis appears without any
 * extra step. A chosen project is remembered in this browser and sent as
 * `?project=<id>` with every API call.
 */

const KEY = 'recurrsive.project';

let selected: string | null = null;
/** Bumped on every explicit change, so views showing project data reload. */
let generation = 0;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  try {
    selected = window.localStorage.getItem(KEY);
  } catch {
    selected = null; // storage unavailable (private mode): the default applies
  }
}

export function getSelectedProject(): string | null {
  return selected;
}

export function getSelectionGeneration(): number {
  return generation;
}

/** Choose a project (`null` = the most recently analysed). */
export function setSelectedProject(id: string | null): void {
  if (id === selected) return;
  selected = id;
  generation++;
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    // remembered for this page only
  }
  for (const listener of listeners) listener();
}

export function subscribeToSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Add `project=<id>` to an API path when a project is chosen. */
export function withProject(path: string): string {
  if (!selected || !path.startsWith('/api/v1/') || /[?&]project=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(selected)}`;
}
