"use client";

/**
 * @module Pager
 *
 * Which part of a longer list is shown, and the way to the rest of it: the
 * same under every list the server gives a page at a time. While another page
 * is on its way the list still shows the one before, and this says so.
 */

import clsx from "clsx";
import { buttonClass } from "@/components/button-class";

export function Pager({
  offset,
  total,
  size,
  loading = false,
  onChange,
  label = "Pagination",
  back = "Previous",
  on = "Next",
  className,
}: {
  /** How many are skipped before the page asked for. */
  offset: number;
  /** How many there are in all. */
  total: number;
  /** How many a page holds at most. */
  size: number;
  /** Whether the page asked for is still on its way. */
  loading?: boolean;
  onChange: (offset: number) => void;
  /** What is paged, when a screen has several lists. */
  label?: string;
  back?: string;
  on?: string;
  className?: string;
}) {
  const last = Math.min(offset + size, total);
  const range = `${(offset + 1).toLocaleString("en")}–${last.toLocaleString("en")} of ${total.toLocaleString("en")}`;
  return (
    <nav className={clsx("flex items-center justify-between gap-3 text-sm text-text-secondary", className)} aria-label={label}>
      <span className="tabular-nums" role="status">
        {loading ? `Loading ${range}…` : range}
      </span>
      {total > size && (
        <span className="flex gap-2">
          <button type="button" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - size))} className={buttonClass("secondary", "sm")}>
            {back}
          </button>
          <button type="button" disabled={last >= total} onClick={() => onChange(offset + size)} className={buttonClass("secondary", "sm")}>
            {on}
          </button>
        </span>
      )}
    </nav>
  );
}
