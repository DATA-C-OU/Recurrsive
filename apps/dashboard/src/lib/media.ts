"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether a CSS media query matches, kept current as the window changes.
 * False on the server and before the first paint, so a page renders its
 * wide layout first; write the query for the case that changes behavior.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Below Tailwind's `xl`, where a list and its detail no longer sit side by side. */
export const STACKED = "(max-width: 1279.98px)";

/** Below Tailwind's `sm`: a phone. */
export const PHONE = "(max-width: 639.98px)";
