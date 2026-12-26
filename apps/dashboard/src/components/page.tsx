'use client';

/**
 * @module Page shell
 *
 * Header + padded content area used by every dashboard page.
 */

import { createContext, useContext, type ReactNode } from 'react';
import { formatCount } from '@/lib/format';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lock } from 'lucide-react';
import clsx from 'clsx';
import Header from './header';
import { useAuth } from '@/lib/auth-context';
import { hasRole, requiredRole } from '@/lib/navigation';
import { buttonClass } from '@/components/button-class';
import { EngineChangedNotice, UnreachableNotice } from '@/components/coverage-notice';
import { ProjectAnalysisBar } from '@/components/analysis-control';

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
  tab,
  subtitle,
  actions,
  children,
  className,
}: {
  title: string;
  /** What its tab is called, when that is not its title. */
  tab?: string;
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
        <div className="flex-1 p-6 max-sm:p-4">
          <div className="card mx-auto max-w-lg p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-fill text-muted">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-base font-semibold text-ink">Only {needed === 'admin' ? 'an admin' : `an ${needed}`} can open this page</p>
            <p className="mt-1.5 text-sm text-muted">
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
      <Header title={title} tab={tab} subtitle={subtitle} actions={actions} />
      {/* What is on it is laid out by the room the page has (`@3xl/page:`), which is not the window's: the navigation and the assistant stand beside it */}
      <div className="@container/page flex-1">
        <div className="p-6 max-sm:p-4">
        <div className={clsx('mx-auto w-full max-w-[var(--rc-content-max)] space-y-6', className)}>
          <ProjectAnalysisBar />
          <UnreachableNotice />
          <EngineChangedNotice />
          {children}
        </div>
        </div>
      </div>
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
    <section id={id} className={clsx('card scroll-mt-6 p-5', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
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
    <nav aria-label="On this page" className="card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
      <span className="text-xs text-muted">On this page</span>
      {items.map((i) => (
        <a key={i.id} href={`#${i.id}`} className="text-link">
          {i.label}
        </a>
      ))}
    </nav>
  );
}

/** A labeled number. A number is written as a count, with its separators; anything else as given (pass DASH for missing data). */
export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{typeof value === 'number' ? formatCount(value) : value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  );
  // A number that counts things a page lists leads to that list
  return href ? (
    <Link href={href} className="card block p-4 hover:bg-raised">
      {body}
    </Link>
  ) : (
    <div className="card p-4">{body}</div>
  );
}

export const inputClass =
  'w-full rounded-lg border border-field bg-input px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/30';
