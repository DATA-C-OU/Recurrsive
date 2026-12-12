/**
 * @module Data states
 *
 * Shared loading / error / empty rendering for every data view, so an API
 * failure is always shown as an error with the server's message and never
 * as zeros or an empty success.
 */

'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import type { ApiState } from '@/hooks/useApi';
import { ApiError, errorMessage } from '@/lib/api/client';
import { useProjectHref } from '@/lib/projects-context';

export function LoadingState({ label = 'Loading…', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-3 text-sm text-text-secondary ${compact ? 'py-6' : 'py-16'}`}
    >
      <Loader2 className="h-5 w-5 animate-spin text-accent-purple" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/**
 * What a failed request means to the person, by its status: whether trying
 * again can help, and what to do instead when it cannot. The server's own
 * message is kept under it; the status code is small print for whoever
 * reports it.
 */
export function failureOf(error: unknown): { title: string; hint?: string; retry: boolean; signIn?: boolean } {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 401) return { title: 'Your session has ended', hint: 'Sign in again to continue.', retry: false, signIn: true };
  if (status === 403) return { title: 'You do not have access to this', hint: 'Your role does not allow it. An admin of this workspace can change that.', retry: false };
  if (status === 404) return { title: 'This no longer exists', hint: 'It may have been removed, or the address is out of date.', retry: false };
  if (status === 429) return { title: 'Too many requests just now', hint: 'Wait a moment, then try again.', retry: true };
  if (status >= 400 && status < 500) return { title: 'The server did not accept this', retry: false };
  return { title: 'Could not load this data', hint: status === 0 ? 'The server could not be reached.' : undefined, retry: true };
}

export function ErrorState({
  error,
  onRetry,
  title,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const failure = failureOf(error);
  const status = error instanceof ApiError && error.status > 0 ? error.status : undefined;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-state-danger/30 bg-state-danger/10 px-4 py-3">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-state-danger" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-state-danger">{title && failure.retry ? title : failure.title}</p>
        {failure.hint && <p className="mt-0.5 text-sm text-state-danger/90">{failure.hint}</p>}
        <p className="mt-0.5 break-words text-sm text-state-danger/80">
          {errorMessage(error)}
          {status !== undefined && <span className="ml-1.5 text-xs text-state-danger/70">(HTTP {status})</span>}
        </p>
        {failure.signIn && (
          <Link href="/login" className="mt-2 inline-block text-sm font-medium text-accent-purple underline">
            Sign in
          </Link>
        )}
      </div>
      {onRetry && failure.retry && (
        <button
          type="button"
          onClick={onRetry}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-state-danger/30 bg-state-danger/10 px-2.5 py-1.5 text-xs font-medium text-state-danger hover:bg-state-danger/20"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  /** Why there is nothing, and what makes something appear: an empty state always says both. */
  description: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="glass-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-text-secondary">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <p className="text-base font-semibold text-text-primary">{title}</p>
      <div className="mt-1.5 max-w-md text-sm text-text-secondary">{description}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/**
 * Until the first analysis has run, analysis-backed endpoints answer
 * 404 with `code: 'NO_ANALYSIS'`. That is an empty state, not a failure.
 */
export function isNotAnalyzedError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404 && err.code === 'NO_ANALYSIS';
}

export function NoAnalysisState({ what = 'this view' }: { what?: string }) {
  const href = useProjectHref();
  return (
    <EmptyState
      title="Not analyzed yet"
      description={`Data for ${what} comes from an analysis of this project. Analyze it from its Overview.`}
      action={
        <Link
          href={href()}
          className="inline-flex items-center gap-2 rounded-xl border border-accent-purple/30 bg-accent-purple/10 px-4 py-2 text-sm font-medium text-accent-purple hover:bg-accent-purple/20"
        >
          Go to the Overview
        </Link>
      }
    />
  );
}

/**
 * Render one `useApi` result: error → loading → empty → content.
 * While a reload is in flight the previous content stays visible.
 */
export function DataView<T>({
  state,
  children,
  isEmpty,
  empty,
  loadingLabel,
  errorTitle,
}: {
  state: ApiState<T>;
  children: (data: T) => ReactNode;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loadingLabel?: string;
  errorTitle?: string;
}) {
  if (state.error && isNotAnalyzedError(state.error)) return <NoAnalysisState />;
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} title={errorTitle} />;
  if (state.data === undefined) return <LoadingState label={loadingLabel} />;
  if (isEmpty?.(state.data)) return <>{empty ?? <EmptyState title="Nothing here yet" description="Nothing has been recorded here yet." />}</>;
  return <>{children(state.data)}</>;
}

/** True when an array-valued result is empty. */
export const isEmptyList = (data: readonly unknown[]) => data.length === 0;
