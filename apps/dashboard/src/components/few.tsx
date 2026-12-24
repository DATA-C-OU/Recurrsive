"use client";

/**
 * @module Few
 *
 * A long list, its first few at once and the rest one press away, in place.
 */

import { useState, type ReactNode } from 'react';
import { plural } from '@/lib/format';

/** The items to show, and the button that shows the others; null when there are none left. */
export function useFew<T>(items: readonly T[], few: number): { shown: readonly T[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const left = items.length - few;
  // One left over is shown: a button in its place would take as much room
  if (all || left <= 1) return { shown: items, more: null };
  return {
    shown: items.slice(0, few),
    more: <button type="button" onClick={() => setAll(true)} className="text-sm text-link">Show {plural(left, 'more', 'more')}</button>,
  };
}
