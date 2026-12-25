"use client";

/**
 * @module Pager
 *
 * Which part of a longer list is shown, and the way to the rest of it: the
 * same under every list the server gives a page at a time. While another page
 * is on its way the list still shows the one before, and this says so. A list
 * the screen has in full is cut into the same pages by `Paged`.
 */

import { useState, type ReactNode } from "react";
import { formatCount } from '@/lib/format';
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
  const range = `${formatCount(offset + 1)}–${formatCount(last)} of ${formatCount(total)}`;
  return (
    <nav className={clsx("flex items-center justify-between gap-3 text-sm text-muted", className)} aria-label={label}>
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

/** A list the screen already has in full, a page at a time; one that fits a page is shown as it is, with no pager. */
export function Paged<T>({
  items,
  size,
  children,
  ...pager
}: {
  items: readonly T[];
  size: number;
  /** The page's items, shown. */
  children: (page: readonly T[]) => ReactNode;
} & Pick<Parameters<typeof Pager>[0], "label" | "back" | "on" | "className">) {
  const [asked, setAsked] = useState(0);
  // A list that got shorter while it was read has its last page, not an empty one
  const offset = Math.min(asked, Math.max(0, Math.ceil(items.length / size) - 1) * size);
  return (
    <>
      {children(items.slice(offset, offset + size))}
      {items.length > size && <Pager offset={offset} total={items.length} size={size} onChange={setAsked} {...pager} />}
    </>
  );
}
