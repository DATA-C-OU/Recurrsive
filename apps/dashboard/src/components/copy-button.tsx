"use client";

/**
 * @module Copy
 *
 * The one way something is copied: a button that says what it copies, that
 * it did, and when it could not. A browser gives pages the clipboard over
 * HTTPS only; a server of one's own is often reached without it, so there it
 * is copied as pages did before.
 */

import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { buttonClass } from '@/components/button-class';

/** Put text on the clipboard; whether it is there. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // refused (a permission, a page in the background): the way below may still work
  }
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0';
  const focused = document.activeElement;
  document.body.append(field);
  field.select();
  const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
  field.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}

/** How long the button says what it did before it can say it again. */
const SAID_MS = 2_500;

export function CopyButton({ text, name, label, className }: {
  text: string;
  /** What is copied, for whoever does not see where the button stands: "the secret", a path. */
  name: string;
  /** Words on the button; an icon alone when left out. */
  label?: string;
  className?: string;
}) {
  const [said, setSaid] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);
  const Icon = said === 'copied' ? Check : said === 'failed' ? X : Copy;
  const result = said === 'copied' ? 'Copied' : said === 'failed' ? 'Could not copy: select it and copy it by hand' : '';
  return (
    <button type="button" onClick={() => void copyText(text).then((ok) => setSaid(ok ? 'copied' : 'failed'))} className={className ?? buttonClass('secondary', 'sm')} aria-label={`Copy ${name}`} title={result || `Copy ${name}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label && (said === 'copied' ? 'Copied' : label)}
      <span className="sr-only" role="status">{result}</span>
    </button>
  );
}
