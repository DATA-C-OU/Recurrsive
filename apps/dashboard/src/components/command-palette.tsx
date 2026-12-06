/**
 * @module Command palette
 *
 * ⌘K / Ctrl+K page switcher. Implements the ARIA combobox + listbox
 * pattern: focus stays in the input, ↑/↓ move the active option, Enter
 * opens it, Escape closes the dialog and focus returns to where it was.
 * Clicking outside the dialog closes it (a document listener, so no
 * clickable non-interactive elements are needed).
 */

'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '@/lib/auth-context';
import { navFor, projectNavFor, type NavItem } from '@/lib/navigation';
import { useProjects } from '@/lib/projects-context';

interface PaletteItem extends NavItem {
  readonly group: string;
}

export function filterPaletteItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (i) =>
      i.label.toLowerCase().includes(q) ||
      i.group.toLowerCase().includes(q) ||
      (i.keywords ?? []).some((k) => k.toLowerCase().includes(q)),
  );
}

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <PaletteDialog onClose={onClose} />;
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { user } = useAuth();
  const { current } = useProjects();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const allItems = useMemo<PaletteItem[]>(
    // The current project's pages first (when one is open), then the workspace's
    () => [...(current ? projectNavFor(current.slug, current.name) : []), ...navFor(user?.role)].flatMap((s) => s.items.map((i) => ({ ...i, group: s.label }))),
    [user?.role, current],
  );
  const items = useMemo(() => filterPaletteItems(allItems, query), [allItems, query]);
  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  // Focus the input on open; restore focus to the opener on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  // Close when clicking outside the dialog.
  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose]);

  function select(item: PaletteItem | undefined) {
    if (!item) return;
    onClose();
    router.push(item.href);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        onClose();
        break;
      case 'ArrowDown':
        e.preventDefault();
        setActive((i) => (items.length ? (Math.min(i, items.length - 1) + 1) % items.length : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => (items.length ? (Math.min(i, items.length - 1) - 1 + items.length) % items.length : 0));
        break;
      case 'Enter':
        e.preventDefault();
        select(items[activeIndex]);
        break;
      case 'Tab':
        // Only the input is focusable inside the dialog; keep focus there.
        e.preventDefault();
        break;
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`;
  let index = -1;
  const groups = [...new Set(items.map((i) => i.group))];

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/70 px-4 pt-[15vh] backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Go to page"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-surface shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items.length ? optionId(activeIndex) : undefined}
            aria-label="Search pages"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder="Search pages…"
            onKeyDown={onKeyDown}
            className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
          <kbd className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-text-secondary">Esc</kbd>
        </div>
        <ul id={listId} role="listbox" aria-label="Pages" className="max-h-[400px] overflow-y-auto py-2">
          {groups.map((group) => (
            <li key={group} role="presentation">
              <div className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-text-secondary" aria-hidden="true">
                {group}
              </div>
              <ul role="group" aria-label={group}>
                {items
                  .filter((i) => i.group === group)
                  .map((item) => {
                    index += 1;
                    const i = index;
                    const Icon = item.icon;
                    return (
                      <li key={item.href} role="presentation">
                        <button
                          type="button"
                          id={optionId(i)}
                          role="option"
                          aria-selected={i === activeIndex}
                          tabIndex={-1}
                          onClick={() => select(item)}
                          onMouseEnter={() => setActive(i)}
                          className={clsx(
                            'flex w-full items-center gap-3 px-4 py-2 text-left text-sm',
                            i === activeIndex ? 'bg-white/10 text-text-primary' : 'text-text-secondary',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {item.label}
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </li>
          ))}
          {items.length === 0 && (
            <li role="presentation" className="px-4 py-8 text-center text-sm text-text-secondary">
              No pages match “{query}”
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
