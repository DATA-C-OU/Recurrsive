/**
 * @module Confirm button
 *
 * An action that cannot be undone, taken in two presses in place: the first
 * says what will happen and asks, the second does it. Asking moves focus to
 * the button that keeps things as they are, so a second Enter never confirms
 * by accident; keeping returns focus to where it was.
 */

'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { buttonClass } from '@/components/button-class';

export function ConfirmButton({
  children,
  label,
  consequence,
  confirm,
  keep = 'Cancel',
  onConfirm,
  disabled = false,
  variant = 'danger',
}: {
  /** What the first button shows: an icon, text, or both. */
  children: ReactNode;
  /** The first button's accessible name, when it shows only an icon. */
  label?: string;
  /** One short sentence: what is lost or stops working. */
  consequence?: string;
  /** The confirming button's text, naming the action ("Delete webhook"). */
  confirm: string;
  /** The text of the button that changes nothing. */
  keep?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  variant?: 'danger' | 'secondary';
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const askRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (asking) {
      asked.current = true;
      keepRef.current?.focus();
    } else if (asked.current) {
      asked.current = false;
      askRef.current?.focus();
    }
  }, [asking]);

  if (!asking) {
    return (
      <button ref={askRef} type="button" disabled={disabled} onClick={() => setAsking(true)} className={buttonClass(variant, 'sm')} aria-label={label}>
        {children}
      </button>
    );
  }

  return (
    <span role="group" aria-label={label ?? confirm} className="flex flex-wrap items-center justify-end gap-2">
      {consequence && <span className="text-xs text-text-secondary">{consequence}</span>}
      <button
        type="button"
        disabled={busy || disabled}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
        className={buttonClass('danger', 'sm')}
      >
        {confirm}
      </button>
      <button ref={keepRef} type="button" disabled={busy} onClick={() => setAsking(false)} className={buttonClass('secondary', 'sm')}>
        {keep}
      </button>
    </span>
  );
}
