"use client";

/**
 * @module Dialog
 *
 * Something asked for that stands over the page until it is closed: Escape
 * or a press outside closes it, Tab stays inside, and the focus goes back to
 * where it was.
 */

import { useEffect, useRef, type ReactNode } from 'react';
import clsx from 'clsx';

const FOCUSABLE = ['a[href]', 'button:not(:disabled)', 'input:not(:disabled)', 'select:not(:disabled)', 'textarea:not(:disabled)', '[tabindex="0"]'].map((s) => `${s}:not([tabindex="-1"])`).join();

export function Dialog({ label, onClose, className, children }: { label: string; onClose: () => void; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement;
    box.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  // Heard on the document: the box itself is nothing to press
  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (e.target instanceof Node && !box.current?.contains(e.target)) onClose();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const inside = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      const [first, last] = [inside[0], inside.at(-1)];
      const out = !box.current?.contains(document.activeElement);
      if (!out && document.activeElement !== (e.shiftKey ? first : last)) return;
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-scrim px-4 pt-[15vh]">
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} className={clsx('max-h-[75vh] w-full overflow-hidden rounded-2xl border border-edge bg-overlay shadow-lg', className ?? 'max-w-xl')}>
        {children}
      </div>
    </div>
  );
}
