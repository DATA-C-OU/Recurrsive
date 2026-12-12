/**
 * @module Data changed
 *
 * The one signal between the event stream and what is on screen: the server
 * said an analysis started, finished or failed, a decision was made, or an
 * opportunity's issue changed, so what a page read about analyses and
 * opportunities may be out of date.
 * `useLiveApi` reads again when it fires.
 */

const listeners = new Set<() => void>();

/** Run `listener` each time the server's data changed; returns the unsubscribe function. */
export function onDataChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tell every reader on the page to read again. */
export function dataChanged(): void {
  for (const listener of [...listeners]) listener();
}
