/**
 * @module useApi
 *
 * The dashboard's one data-fetching hook.
 *
 * ```tsx
 * const findings = useApi(() => getFindings({ severity }), [severity]);
 * // findings.data / findings.error / findings.loading / findings.reload()
 * ```
 *
 * - `fn` runs on mount and whenever `deps` change (or `reload()` is called).
 * - `loading` is true until the call for the current deps settles.
 * - `error` is the thrown error for the current deps, never swallowed.
 * - `data` keeps the last successful value while a reload is in flight so
 *   views do not flash; it is `undefined` until the first success and after
 *   a failure.
 * - Results of superseded calls are discarded.
 * - A call nobody answered (the server restarts, the network is gone) is made
 *   again by itself once the server answers.
 *
 * State only changes inside the promise callbacks, so the hook does not set
 * state synchronously inside an effect.
 */

'use client';

import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { isNoAnswer } from '@/lib/api/client';
import { onDataChanged } from '@/lib/data-changed';
import { onServerBack } from '@/lib/server-away';

export interface ApiState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/** What `useApi` gives: what was read, and how an answer takes its place. */
export interface Reading<T> extends ApiState<T> {
  /** What a change made here was answered with stands for what was read, until it is read again. */
  set: (data: T) => void;
}

export interface UseApiOptions {
  /** When false the call is not made; `loading` is false and `data` stays as it was. */
  enabled?: boolean;
  /**
   * Read again whenever the server says analyses or decisions changed (see
   * `lib/data-changed.ts`). For what a page shows of them; never for a form's
   * source, which must not change under the person filling it in.
   */
  live?: boolean;
}

interface Settled<T> {
  key: readonly unknown[];
  data: T | undefined;
  error: Error | null;
}

function sameKey(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

export function useApi<T>(
  fn: () => Promise<T>,
  deps: DependencyList = [],
  options: UseApiOptions = {},
): Reading<T> {
  const enabled = options.enabled ?? true;
  const [nonce, setNonce] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const key: readonly unknown[] = [...deps, nonce, enabled];

  useEffect(() => {
    if (!enabled) return;
    let canceled = false;
    const requestKey = key;
    fn().then(
      (data) => {
        if (!canceled) setSettled({ key: requestKey, data, error: null });
      },
      (err: unknown) => {
        if (canceled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Drop earlier data so a failed refresh is never shown as current numbers.
        setSettled({ key: requestKey, data: undefined, error: toError(err) });
      },
    );
    return () => {
      canceled = true;
    };
    // `key` spreads the caller's deps; `fn` is intentionally read from the render that changed them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, key);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const set = useCallback((data: T) => setSettled((s) => (s ? { ...s, data, error: null } : s)), []);

  const live = (options.live ?? false) && enabled;
  useEffect(() => (live ? onDataChanged(reload) : undefined), [live, reload]);

  const current = settled !== null && sameKey(settled.key, key);
  // Nobody answered this one: it is asked again when somebody does
  const unanswered = current && isNoAnswer(settled.error);
  useEffect(() => (unanswered ? onServerBack(reload) : undefined), [unanswered, reload]);
  return {
    data: settled?.data,
    error: current ? settled.error : null,
    loading: enabled && !current,
    reload,
    set,
  };
}

/**
 * `useApi` for what a page shows of analyses and opportunities: it reads
 * again when the server says they changed, so the page is current without a
 * reload while the header says "Live".
 */
export function useLiveApi<T>(fn: () => Promise<T>, deps: DependencyList = [], options: Omit<UseApiOptions, 'live'> = {}): Reading<T> {
  return useApi(fn, deps, { ...options, live: true });
}
