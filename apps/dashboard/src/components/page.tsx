'use client';

/**
 * @module Page shell
 *
 * Header + padded content area used by every dashboard page.
 */

import { createContext, useContext, type ReactNode } from 'react';
import clsx from 'clsx';
import Header from './header';

/**
 * Inside a tab of another page (History's Timeline, Health's Runs…), a view's
 * own <Page> renders its content only: one header per screen.
 */
const EmbeddedContext = createContext(false);

export function Embedded({ children }: { children: ReactNode }) {
  return <EmbeddedContext.Provider value>{children}</EmbeddedContext.Provider>;
}

export function Page({
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const embedded = useContext(EmbeddedContext);
  if (embedded) {
    return (
      <div className={clsx('space-y-6', className)}>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {children}
      </div>
    );
  }
  return (
    <div className="flex min-h-screen flex-col">
      <Header title={title} subtitle={subtitle} actions={actions} />
      <div className={clsx('flex-1 space-y-6 p-6', className)}>{children}</div>
    </div>
  );
}

/** A titled card section. */
export function Section({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx('glass-card p-5', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-text-primary">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-text-secondary">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** A labelled number. `value` is shown as given; pass DASH for missing data. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="glass-card p-4">
      <p className="text-xs font-medium text-text-secondary">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-text-primary">{value}</p>
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </div>
  );
}

const BUTTON_STYLES = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 border border-blue-500', // white text ≥ 5.2:1 in both states
  secondary: 'bg-white/5 text-text-primary hover:bg-white/10 border border-white/10',
  danger: 'bg-red-500/10 text-red-200 hover:bg-red-500/20 border border-red-500/30',
} as const;

export function buttonClass(variant: keyof typeof BUTTON_STYLES = 'secondary', size: 'sm' | 'md' = 'md'): string {
  return clsx(
    'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
    size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
    BUTTON_STYLES[variant],
  );
}

export const inputClass =
  'w-full rounded-lg border border-white/10 bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue/60 focus:outline-none';
