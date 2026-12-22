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
  primary: 'bg-accent-purple text-text-inverse hover:bg-accent-purple-hover border border-accent-purple',
  secondary: 'bg-card text-text-primary hover:bg-card-hover border border-border',
  danger: 'bg-state-danger/10 text-state-danger hover:bg-state-danger/15 border border-state-danger/30',
} as const;

export function buttonClass(variant: keyof typeof BUTTON_STYLES = 'secondary', size: 'sm' | 'md' = 'md'): string {
  return clsx(
    // Disabled looks disabled whatever its variant: a neutral fill, not a fainter primary that still reads as the action
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:border-border disabled:bg-card disabled:text-text-muted',
    size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
    BUTTON_STYLES[variant],
  );
}
