/**
 * While the server is away (a restart, no network): one question is asked
 * until somebody answers, then what could not be read is read, by itself.
 */

import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataView } from '../../components/data-state';
import { SaidBar } from '../../components/said';
import { useApi, type Reading } from '../../hooks/useApi';
import { apiFetch } from '../../lib/api/client';
import { AuthProvider, useAuth } from '../../lib/auth-context';
import { AWAY_HEADER } from '../../lib/away-header';
import { gotNoAnswer, useServerAway } from '../../lib/server-away';
import { fetchMock, jsonResponse } from '../fixtures';
import { PRODUCT } from '@/lib/product';

/** What the dashboard's own server answers while the API server is not there. */
const nobody = () => new Response(JSON.stringify({ error: 'Bad Gateway', message: `The ${PRODUCT.name} server could not be reached (ECONNREFUSED).` }), { status: 502, headers: { 'content-type': 'application/json', [AWAY_HEADER]: '1' } });

let up = true;
const asked: string[] = [];
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  up = true;
  asked.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const path = String(input);
    asked.push(path);
    if (!up) return Promise.resolve(nobody());
    return Promise.resolve(path === '/api/auth/session' ? jsonResponse({ data: { user: { id: 'u', username: 'ada', role: 'admin' } } }) : jsonResponse({ data: ['one'] }));
  });
});
afterEach(async () => {
  // The state is the tab's: the next test starts with a server that answers
  up = true;
  await wait(60_000);
  vi.useRealTimers();
});

describe('no answer', () => {
  it('is one the dashboard, a proxy or a CDN gives in the server\'s place; never the server refusing, failing or being slow', () => {
    const said = (status: number, type: string, headers: Record<string, string> = {}) => gotNoAnswer(new Response('x', { status, headers: { 'content-type': type, ...headers } }));
    expect(gotNoAnswer(nobody())).toBe(true);
    for (const status of [502, 503, 521, 522, 523]) expect(said(status, 'text/html'), String(status)).toBe(true);
    expect(said(503, 'application/json; charset=utf-8'), 'the server says why').toBe(false);
    for (const status of [200, 401, 404, 429, 500, 504]) expect(said(status, 'text/plain'), String(status)).toBe(false);
  });
});

describe('while the server is away', () => {
  function Page() {
    const list: Reading<string[]> = useApi(() => apiFetch<string[]>('/api/v1/things'));
    return <><DataView state={list}>{(things) => <p>{things.join()}</p>}</DataView><SaidBar /></>;
  }

  it('what is not read waits, without an alarm, and is read by itself once the server answers', async () => {
    up = false;
    render(<Page />);
    await wait(0);
    expect(screen.getByText('Waiting for the server…')).toBeInTheDocument();
    expect(screen.getByTestId('away')).toHaveTextContent(`The ${PRODUCT.name} server is not answering. It may be restarting. This page goes on by itself when it is back.`);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    // One question at a time, less and less often, and the page's own request is not repeated meanwhile
    await wait(60_000);
    const questions = asked.filter((path) => path === '/api/auth/session').length;
    expect(questions).toBeGreaterThan(5);
    expect(questions).toBeLessThan(12);
    expect(asked.filter((path) => path === '/api/v1/things')).toHaveLength(1);
    up = true;
    for (let s = 0; s < 11 && !screen.queryByText('one'); s++) await wait(1_000);
    expect(screen.getByText('one')).toBeInTheDocument();
    expect(screen.queryByTestId('away')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('The server answers again.');
    // Then nothing more is asked
    const total = asked.length;
    await wait(60_000);
    expect(asked).toHaveLength(total);
  });

  it('nobody is signed out: the session is asked for until somebody can say whose it is', async () => {
    up = false;
    const { result } = renderHook(() => ({ auth: useAuth(), away: useServerAway() }), { wrapper: AuthProvider });
    await wait(5_000);
    expect(result.current).toMatchObject({ away: true, auth: { loading: true, user: null, error: null } });
    up = true;
    await wait(11_000);
    expect(result.current).toMatchObject({ away: false, auth: { loading: false, user: { username: 'ada' }, error: null } });
  });

  it('a browser with no network is the same', async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<Page />);
    await wait(0);
    expect(screen.getByTestId('away')).toBeInTheDocument();
    await wait(2_000);
    expect(screen.getByText('one')).toBeInTheDocument();
  });
});
