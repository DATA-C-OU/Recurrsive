"use client";

/**
 * @module useKept
 *
 * How a person likes a page set up (a sidebar narrowed, a density), kept in
 * their browser: it is there after a reload and in their other tabs, and the
 * server never hears of it. What is shown belongs in the address instead,
 * where it can be shared.
 */

import { useCallback, useSyncExternalStore } from 'react';

const CHANGED = 'recurrsive-kept-changed';

function subscribe(listener: () => void): () => void {
  addEventListener(CHANGED, listener);
  addEventListener('storage', listener);
  return () => {
    removeEventListener(CHANGED, listener);
    removeEventListener('storage', listener);
  };
}

/** What was chosen in a browser that keeps nothing (a private window, a policy): it holds until the page is left. */
const held = new Map<string, string>();

function read(key: string): string | null {
  try {
    return held.get(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** One of `choices`, the first until the person chooses another. */
export function useKept<T extends string>(name: string, choices: readonly [T, ...T[]]): [T, (choice: T) => void] {
  const key = `recurrsive-${name}`;
  const kept = useSyncExternalStore(subscribe, () => read(key), () => null);
  const choose = useCallback(
    (choice: T) => {
      try {
        localStorage.setItem(key, choice);
      } catch {
        held.set(key, choice);
      }
      dispatchEvent(new Event(CHANGED));
    },
    [key],
  );
  return [choices.find((c) => c === kept) ?? choices[0], choose];
}
