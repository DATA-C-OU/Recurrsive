'use client';

/**
 * @module Page shell
 *
 * Header + padded content area used by every dashboard page.
 */

import { createContext, useContext, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lock } from 'lucide-react';
import clsx from 'clsx';
import Header from './header';
import { useAuth } from '@/lib/auth-context';
import { hasRole, requiredRole } from '@/lib/navigation';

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
  const pathname = usePathname();
  const { user } = useAuth();
  // A page a role may not open says so, instead of loading and failing (a bookmark, a shared link)
  const needed = requiredRole(pathname ?? '');
  if (!embedded && user && needed && !hasRole(user.role, needed)) {
    return (
      <div className="flex min-h-screen flex-col">
        <Header title={title} subtitle={subtitle} />
        <div className="flex-1 p-6">
          <div className="glass-card mx-auto max-w-lg p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-text-secondary">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-base font-semibold text-text-primary">Only {needed === 'admin' ? 'an admin' : `an ${needed}`} can open this page</p>
            <p className="mt-1.5 text-sm text-text-secondary">
              You are signed in as {user.role === 'admin' ? 'an admin' : `a${user.role === 'analyst' ? 'n' : ''} ${user.role}`}. If you need it, ask an admin of this workspace.
            </p>
            <Link href="/" className={clsx(buttonClass('secondary'), 'mt-5')}>
              Back to projects
            </Link>
          </div>
        </div>
      </div>
    );
  }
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
      <div className={clsx('mx-auto w-full max-w-[var(--rc-content-max)] flex-1 space-y-6 p-6', className)}>{children}</div>
    </div>
  );
}

/** A titled card section. */
export function Section({
  id,
  title,
  description,
  actions,
  children,
  className,
}: {
  /** An anchor other parts of the page link to (`#gate`). */
  id?: string;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={clsx('glass-card scroll-mt-6 p-5', className)}>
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

/**
 * The sections of a long page, as links to each (`Section`s, or anything
 * with the `id`). Only the sections the person can see are given.
 */
export function OnThisPage({ items }: { items: ReadonlyArray<{ id: string; label: string }> }) {
  return (
    <nav aria-label="On this page" className="glass-card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
      <span className="text-xs text-text-secondary">On this page</span>
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} className="text-accent-purple hover:underline">
          {i.label}
        </a>
      ))}
    </nav>
  );
}

/** A labeled number. `value` is shown as given; pass DASH for missing data. */
export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-text-secondary">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-text-primary">{value}</p>
      {hint && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
    </>
  );
  // A number that counts things a page lists leads to that list
  return href ? (
    <Link href={href} className="glass-card block p-4 hover:bg-card-hover">
      {body}
    </Link>
  ) : (
    <div className="glass-card p-4">{body}</div>
  );
}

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

export const inputClass =
  'w-full rounded-lg border border-border bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-purple/60 focus:outline-none';
export interface SelectOption {
  value: string;
  label: string;
}

/**
 * A labeled select control shared by project filters and settings forms.
 * Keep "All" as the empty value so URL state remains portable.
 */
export function SelectField({
  label,
  value,
  onChange,
  options,
  allLabel = 'All',
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  allLabel?: string;
  className?: string;
}) {
  return (
    <label className={clsx('block min-w-0 text-xs text-text-secondary', className)}>
      <span className="mb-1 block">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={clsx(inputClass, 'min-h-11 py-2 text-xs')}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

