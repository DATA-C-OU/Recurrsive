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

export function LoadingState({ label = 'Loading…', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-3 text-sm text-text-secondary ${compact ? 'py-6' : 'py-16'}`}
    >
      <Loader2 className="h-5 w-5 animate-spin text-accent-cyan" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = 'Could not load this data',
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const status = error instanceof ApiError && error.status > 0 ? ` (HTTP ${error.status})` : '';
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/[0.08] px-4 py-3">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-300" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-red-200">
          {title}
          {status}
        </p>
        <p className="mt-0.5 break-words text-sm text-red-200/90">{errorMessage(error)}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20"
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
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="glass-card flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-text-secondary">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <p className="text-base font-semibold text-text-primary">{title}</p>
      {description && <div className="mt-1.5 max-w-md text-sm text-text-secondary">{description}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/**
 * Until the first analysis has run, analysis-backed endpoints answer with
 * one of these errors (the server is not consistent about which). That is
 * an empty state, not a failure.
 */
const NOT_ANALYZED: ReadonlyArray<readonly [number, string]> = [
  [503, 'Server not initialized'],
  [404, 'No analysis results available'],
  [404, 'No analysis data'],
];

export function isNotAnalyzedError(err: unknown): boolean {
  return err instanceof ApiError && NOT_ANALYZED.some(([status, code]) => err.status === status && err.code === code);
}

export function NoAnalysisState({ what = 'this view' }: { what?: string }) {
  return (
    <EmptyState
      title="No analysis has run yet"
      description={`Data for ${what} comes from an analysis run. Register a project and run an analysis to populate it.`}
      action={
        <Link
          href="/projects"
          className="inline-flex items-center gap-2 rounded-xl border border-accent-blue/30 bg-accent-blue/10 px-4 py-2 text-sm font-medium text-blue-200 hover:bg-accent-blue/20"
        >
          Go to Projects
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
  if (isEmpty?.(state.data)) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return <>{children(state.data)}</>;
}

/** True when an array-valued result is empty. */
export const isEmptyList = (data: readonly unknown[]) => data.length === 0;
