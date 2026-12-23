"use client";

/**
 * @module Pager
 *
 * Which part of a longer list is shown, and the way to the rest of it: the
 * same under every list the server gives a page at a time.
 */

import clsx from "clsx";
import { buttonClass } from "@/components/button-class";

export function Pager({
  offset,
  shown,
  total,
  size,
  onChange,
  label = "Pagination",
  back = "Previous",
  on = "Next",
  className,
}: {
  /** How many are skipped before the page shown. */
  offset: number;
  /** How many the page shown holds. */
  shown: number;
  /** How many there are in all. */
  total: number;
  /** How many a page holds at most. */
  size: number;
  onChange: (offset: number) => void;
  /** What is paged, when a screen has several lists. */
  label?: string;
  back?: string;
  on?: string;
  className?: string;
}) {
  return (
    <nav className={clsx("flex items-center justify-between gap-3 text-sm text-text-secondary", className)} aria-label={label}>
      <span className="tabular-nums" role="status">
        {(offset + 1).toLocaleString("en")}–{(offset + shown).toLocaleString("en")} of {total.toLocaleString("en")}
      </span>
      {total > size && (
        <span className="flex gap-2">
          <button type="button" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - size))} className={buttonClass("secondary", "sm")}>
            {back}
          </button>
          <button type="button" disabled={offset + shown >= total} onClick={() => onChange(offset + size)} className={buttonClass("secondary", "sm")}>
            {on}
          </button>
        </span>
      )}
    </nav>
  );
}
