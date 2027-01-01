/**
 * A link to a place in a page lands there. The browser looks for the place
 * once, as the page opens: before it is drawn, which is when what it shows
 * was read, and before what stands above it pushes it down. So the page goes
 * there as it takes shape, until the person does something: from then on
 * where it stands is theirs.
 */

import { useEffect } from 'react';

const THEIRS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** What the address names in the page; null for an address that names nothing in it. */
function placeAsked(): HTMLElement | null {
  try {
    return document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
  } catch {
    return null; // not written as an address is: nothing has that name
  }
}

export function useLands(): void {
  useEffect(() => {
    const land = () => placeAsked()?.scrollIntoView();
    const shape = new ResizeObserver(land);
    const leave = () => shape.disconnect();
    const follow = () => {
      leave();
      if (!window.location.hash) return;
      shape.observe(document.body);
      land();
    };
    follow();
    window.addEventListener('hashchange', follow);
    for (const did of THEIRS) window.addEventListener(did, leave, { passive: true });
    return () => {
      leave();
      window.removeEventListener('hashchange', follow);
      for (const did of THEIRS) window.removeEventListener(did, leave);
    };
  }, []);
}
