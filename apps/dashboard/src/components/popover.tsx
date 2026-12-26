'use client';

/**
 * @module Popover
 *
 * Something small that opens beside what was pressed, over the page: more
 * about it, and what can be done. The browser does the work (the `popover`
 * attribute): it opens and closes it, closes it on Escape or a press
 * elsewhere, gives the focus back, tells a screen reader whether it is open,
 * and places it (`.popover` in globals.css) where there is room.
 */

import { useId, type CSSProperties, type ReactNode } from 'react';

export function Popover({ label, summary, className, children }: {
  /** What it holds, for whoever cannot see it. */
  label: string;
  /** What is pressed. */
  summary: ReactNode;
  /** The look of what is pressed. */
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const anchor = `--${id.replace(/[^\w-]/g, '')}`;
  return (
    <>
      <button type="button" popoverTarget={id} style={{ anchorName: anchor } as CSSProperties} className={className}>{summary}</button>
      <div id={id} popover="auto" role="group" aria-label={label} style={{ positionAnchor: anchor } as CSSProperties} className="popover rounded-xl border border-edge bg-overlay text-sm text-ink shadow-lg">
        {children}
      </div>
    </>
  );
}
