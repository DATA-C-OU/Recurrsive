/**
 * @module Button style
 *
 * The look of a button, for a `<button>` or a link that acts as one. It is a
 * plain function in a module of its own, without 'use client', because pages
 * rendered on the server use it too: a function exported from a client module
 * cannot be called there.
 */

import clsx from 'clsx';

const BUTTON_STYLES = {
  // The one thing to press here: the only button in the brand's color
  primary: 'border border-brand bg-brand text-inverse hover:border-brand-hover hover:bg-brand-hover',
  // One of several to choose from, or something that is on, says so (`aria-pressed`) and shows it
  secondary: 'border border-edge bg-surface text-ink hover:bg-raised aria-pressed:border-brand/40 aria-pressed:bg-brand/10 aria-pressed:text-brand',
  // Said by its words and its color; filled only once it is about to be pressed
  danger: 'border border-edge bg-surface text-danger hover:border-danger/40 hover:bg-danger/10',
} as const;

export function buttonClass(variant: keyof typeof BUTTON_STYLES = 'secondary', size: 'sm' | 'md' = 'md'): string {
  return clsx(
    // Disabled looks disabled whatever its variant: a neutral fill, not a fainter primary that still reads as the action
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:border-line disabled:bg-fill disabled:text-disabled',
    size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
    BUTTON_STYLES[variant],
  );
}
