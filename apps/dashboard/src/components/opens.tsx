"use client";

/**
 * @module Opens
 *
 * What most people do not need at once, said by its name and opened by
 * whoever does: a row of its own (`Opens`, several of them in `Rows`), or a
 * line under what it is a detail of (`More`).
 */

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { ChevronRight } from 'lucide-react';
import clsx from 'clsx';

/** What says that a row opens, and that it is open. */
function Turn({ className }: { className?: string }) {
  return <ChevronRight className={clsx('shrink-0 transition-transform group-open:rotate-90', className)} aria-hidden="true" />;
}

/**
 * What a link to `id` opens, and brings to the top: a row is drawn after what
 * it shows was read, when the browser has already looked for it.
 */
export function useOpenIfAsked(id: string | undefined): RefObject<HTMLDetailsElement | null> {
  const row = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!id) return;
    const openIfAsked = () => {
      if (window.location.hash !== `#${id}` || !row.current) return;
      row.current.open = true;
      row.current.scrollIntoView();
    };
    openIfAsked();
    window.addEventListener('hashchange', openIfAsked);
    return () => window.removeEventListener('hashchange', openIfAsked);
  }, [id]);
  return row;
}

/** One row that opens. A link to its `id` opens it. */
export function Opens({ id, summary, open = false, onOpen, className, children, ...rest }: {
  id?: string;
  summary: ReactNode;
  /** Open when the page is. */
  open?: boolean;
  /** Each time it is opened: for what is read only then. */
  onOpen?: () => void;
  className?: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  const row = useOpenIfAsked(id);
  return (
    <details ref={row} id={id} open={open} onToggle={onOpen && ((e) => { if (e.currentTarget.open) onOpen(); })} className={clsx('group scroll-mt-20 rounded-lg border border-edge bg-surface', className)} {...rest}>
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-raised [&::-webkit-details-marker]:hidden">
        <Turn className="mt-0.5 h-4 w-4 text-muted" />
        <span className="min-w-0 flex-1 break-words">{summary}</span>
      </summary>
      <div className="space-y-3 border-t border-edge p-3">{children}</div>
    </details>
  );
}

/** Rows that open, one under the other in one frame. */
export function Rows({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('divide-y divide-line overflow-hidden rounded-lg border border-edge bg-surface [&>details]:rounded-none [&>details]:border-x-0 [&>details]:border-b-0 [&>details:first-child]:border-t-0', className)}>
      {children}
    </div>
  );
}

/** What a row is about and what it comes to, on one line: "Effort: 7 h". */
export function RowSummary({ name, children }: { name: string; children: ReactNode }) {
  return (
    <span className="flex flex-wrap gap-x-4">
      <span className="w-40 shrink-0 text-muted">{name}</span>{' '}
      <span className="min-w-0 flex-1 basis-48">{children}</span>
    </span>
  );
}

/** A line that opens, in the size of the text around it. */
export function More({ summary, className, children }: { summary: ReactNode; className?: string; children: ReactNode }) {
  return (
    <details className={clsx('group', className)}>
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <Turn className="h-3.5 w-3.5" />
        {summary}
      </summary>
      <div className="mt-1 space-y-1">{children}</div>
    </details>
  );
}
