/**
 * useApi: loading → data, errors surfaced (never as empty data), reload,
 * superseded results discarded, disabled calls not made.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useApi } from '../../hooks/useApi';
import { DataView } from '../../components/data-state';
import { ApiError } from '../../lib/api/client';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('useApi', () => {
  it('starts loading, then returns data', async () => {
    const { result } = renderHook(() => useApi(() => Promise.resolve([1, 2, 3]), []));
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([1, 2, 3]);
    expect(result.current.error).toBeNull();
  });

  it('shows what a change was answered with, and then what it reads next: an answer never hides what came after it', async () => {
    const reads = ['proposed', 'validated'];
    const { result } = renderHook(() => useApi(() => Promise.resolve(reads.shift()), []));
    await waitFor(() => expect(result.current.data).toBe('proposed'));
    act(() => result.current.set('accepted'));
    expect(result.current.data).toBe('accepted');
    expect(result.current.loading).toBe(false);
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toBe('validated'));
  });

  it('surfaces the error and no data when the call fails', async () => {
    const { result } = renderHook(() =>
      useApi(() => Promise.reject(new ApiError(500, 'Graph query failed', '/api/v1/graph/stats')), []),
    );
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error?.message).toBe('Graph query failed');
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(false);
  });

  it('reload() calls again and replaces the data', async () => {
    let n = 0;
    const fn = vi.fn(() => Promise.resolve(++n));
    const { result } = renderHook(() => useApi(fn, []));
    await waitFor(() => expect(result.current.data).toBe(1));
    act(() => result.current.reload());
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBe(1); // previous value stays visible while reloading
    await waitFor(() => expect(result.current.data).toBe(2));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('a failed reload drops the earlier data', async () => {
    let fail = false;
    const { result } = renderHook(() => useApi(() => (fail ? Promise.reject(new Error('boom')) : Promise.resolve('ok')), []));
    await waitFor(() => expect(result.current.data).toBe('ok'));
    fail = true;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error?.message).toBe('boom'));
    expect(result.current.data).toBeUndefined();
  });

  it('discards the result of a call superseded by new deps', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const calls = { a: first.promise, b: second.promise } as const;
    const { result, rerender } = renderHook(({ key }: { key: 'a' | 'b' }) => useApi(() => calls[key], [key]), {
      initialProps: { key: 'a' },
    });
    rerender({ key: 'b' });
    await act(async () => {
      second.resolve('from b');
      await second.promise;
    });
    await act(async () => {
      first.resolve('from a');
      await first.promise;
    });
    expect(result.current.data).toBe('from b');
    expect(result.current.loading).toBe(false);
  });

  it('does not call when disabled', async () => {
    const fn = vi.fn(() => Promise.resolve(1));
    const { result, rerender } = renderHook(({ on }: { on: boolean }) => useApi(fn, [], { enabled: on }), {
      initialProps: { on: false },
    });
    expect(result.current.loading).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    rerender({ on: true });
    await waitFor(() => expect(result.current.data).toBe(1));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('DataView', () => {
  function View({ fn }: { fn: () => Promise<string[]> }) {
    const state = useApi(fn, []);
    return (
      <DataView state={state} loadingLabel="Loading things…" isEmpty={(d) => d.length === 0} empty={<p>Nothing yet</p>}>
        {(d) => <p>{d.join(',')}</p>}
      </DataView>
    );
  }

  it('renders loading, then content', async () => {
    render(<View fn={() => Promise.resolve(['a', 'b'])} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading things…');
    expect(await screen.findByText('a,b')).toBeInTheDocument();
  });

  it('renders the empty state for an empty result', async () => {
    render(<View fn={() => Promise.resolve([])} />);
    expect(await screen.findByText('Nothing yet')).toBeInTheDocument();
  });

  it('renders the server message and a retry button on a failure retrying can cure, never the empty state', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new ApiError(502, 'The API server is not reachable.', '/x')).mockResolvedValueOnce(['ok']);
    render(<View fn={fn} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The API server is not reachable.');
    expect(alert).toHaveTextContent('HTTP 502');
    expect(screen.queryByText('Nothing yet')).not.toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Retry' }).click());
    expect(await screen.findByText('ok')).toBeInTheDocument();
  });

  it('says what a refusal or a missing record means, and offers no retry that cannot help', async () => {
    render(<View fn={() => Promise.reject(new ApiError(403, 'Requires admin role', '/x'))} />);
    const refused = await screen.findByRole('alert');
    expect(refused).toHaveTextContent('You do not have access to this');
    expect(refused).toHaveTextContent('Requires admin role');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('says a record that is gone is gone', async () => {
    render(<View fn={() => Promise.reject(new ApiError(404, 'Opportunity not found', '/x'))} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This no longer exists');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('sends a person whose session ended to sign in, not to retry', async () => {
    render(<View fn={() => Promise.reject(new ApiError(401, 'Session expired', '/x'))} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has ended');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('treats 404 NO_ANALYSIS as no analysis yet', async () => {
    const err = new ApiError(404, 'No analysis yet. Run POST /api/v1/analyze first.', '/x', 'NO_ANALYSIS');
    render(<View fn={() => Promise.reject(err)} />);
    expect(await screen.findByText('Not analyzed yet')).toBeInTheDocument();
  });

  it('shows a 503 as an error, not as an empty state', async () => {
    render(<View fn={() => Promise.reject(new ApiError(503, 'Service unavailable', '/x', 'Service Unavailable'))} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable');
  });

  it('shows other 404s as errors', async () => {
    render(<View fn={() => Promise.reject(new ApiError(404, 'No finding with ID "x"', '/x', 'Not found'))} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No finding with ID "x"');
  });
});
