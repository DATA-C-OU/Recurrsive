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

/** Narrower than this a page has no room for a list and its detail side by side (`@5xl/page:`). */
const SIDE_BY_SIDE = 1024;

/** The pages' own box, which the navigation and the assistant leave more or less of. */
const page = (): HTMLElement | null => document.getElementById("main-content");

function onPageWidth(onChange: () => void): () => void {
  const box = page();
  if (!box) return () => undefined;
  const observer = new ResizeObserver(onChange);
  observer.observe(box);
  return () => observer.disconnect();
}

/** Whether a list and its detail stand one under the other here, kept current as the page widens or narrows. */
export const useStacked = (): boolean =>
  useSyncExternalStore(onPageWidth, () => (page()?.clientWidth ?? SIDE_BY_SIDE) < SIDE_BY_SIDE, () => false);

/** Below Tailwind's `sm`: a phone. */
export const PHONE = "(max-width: 639.98px)";
