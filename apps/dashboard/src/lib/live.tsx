'use client';

/**
 * @module Live updates
 *
 * One connection per browser tab to the API server's event stream (`/ws`),
 * held while someone is signed in. When the server says an analysis started,
 * finished or failed, or a decision was made on an opportunity, the pages
 * read again what they show of them (`lib/data-changed.ts`, `useLiveApi`):
 * a run started by a schedule, a push or a colleague appears without a
 * reload, and so does a decision someone else made.
 *
 * The socket is opened with a one-time ticket this dashboard's server asks
 * the API server for (`POST /api/auth/ws-ticket`): the session stays in its
 * HttpOnly cookie and never reaches the page's scripts or an address.
 *
 * The connection is kept: after a drop it is opened again, waiting a little
 * longer each time up to half a minute, for as long as the person is signed
 * in. What changed meanwhile is read once it is back.
 *
 * Reading again is bounded: a burst of events is one read, a stream of them
 * (projects analyzed one after another) one read every three seconds, and a tab nobody is looking at
 * reads nothing until it is looked at again.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth-context';
import { dataChanged } from '@/lib/data-changed';
import { gotNoAnswer, noAnswer } from '@/lib/server-away';

/** `connected`: live. `connecting` / `reconnecting`: being opened. `disconnected`: not available (signed out, or it keeps failing). */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

/** An event of the stream. */
export interface LiveEvent {
  type: string;
  timestamp: string;
  data: Record<string, unknown>;
  project?: { id: string | null; name: string };
}

/** Events after which what a page shows of analyses and opportunities may be out of date. */
const CHANGES: ReadonlySet<string> = new Set(['analysis:started', 'analysis:complete', 'analysis:error', 'opportunity:updated', 'opportunity:issue', 'opportunity:fix']);
/** Several events in quick succession (a run ending and the next starting) are one reason to read again. */
const SETTLE_MS = 300;
/** While events keep coming (several projects analyzed one after another), pages read again this often at most. */
const MIN_GAP_MS = 3000;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;
/** Failures in a row after which the header says "Offline" (the connection is still retried). */
const OFFLINE_AFTER = 3;

/** ws(s)://<api host>/ws derived from NEXT_PUBLIC_API_URL, for a deployment that sets no RECURRSIVE_WS_URL. */
function defaultSocketUrl(): string {
  const api = process.env.NEXT_PUBLIC_API_URL;
  return api ? `${api.replace(/^http/, 'ws').replace(/\/$/, '')}/ws` : 'ws://localhost:3000/ws';
}

type Ticket = { ticket: string; url: string } | 'signed-out' | 'unavailable';

async function askTicket(): Promise<Ticket> {
  try {
    const res = await fetch('/api/auth/ws-ticket', { method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45_000) });
    if (res.status === 401) return 'signed-out';
    if (gotNoAnswer(res)) noAnswer();
    if (!res.ok) return 'unavailable';
    const body = (await res.json()) as { data?: { ticket?: unknown; url?: unknown } };
    if (typeof body.data?.ticket !== 'string') return 'unavailable';
    return { ticket: body.data.ticket, url: typeof body.data.url === 'string' && body.data.url ? body.data.url : defaultSocketUrl() };
  } catch {
    return 'unavailable';
  }
}

/**
 * Keep the stream open until `stop()` is called. `onStatus` is told each
 * change of state; readers are told through `dataChanged()`.
 */
function keepConnected(onStatus: (status: ConnectionStatus) => void): () => void {
  let stopped = false;
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let wasConnected = false;
  let lastTold = 0;
  let missedWhileHidden = false;

  const changed = () => {
    if (settle) return;
    settle = setTimeout(() => {
      settle = null;
      if (stopped) return;
      // A tab nobody is looking at reads nothing; it reads once when it is looked at again
      if (document.hidden) {
        missedWhileHidden = true;
        return;
      }
      lastTold = Date.now();
      dataChanged();
    }, Math.max(SETTLE_MS, lastTold + MIN_GAP_MS - Date.now()));
  };

  const onVisibility = () => {
    if (document.hidden || !missedWhileHidden) return;
    missedWhileHidden = false;
    changed();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const again = () => {
    if (stopped) return;
    failures += 1;
    onStatus(failures >= OFFLINE_AFTER ? 'disconnected' : 'reconnecting');
    retry = setTimeout(() => void open(), Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS));
  };

  async function open(): Promise<void> {
    retry = null;
    const grant = await askTicket();
    if (stopped) return;
    if (grant === 'signed-out') {
      // The session is over: the next request any page makes sends the person to the login page
      onStatus('disconnected');
      return;
    }
    if (grant === 'unavailable') return again();

    let ws: WebSocket;
    try {
      ws = new WebSocket(`${grant.url}${grant.url.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(grant.ticket)}`);
    } catch {
      return again();
    }
    socket = ws;

    ws.onmessage = (message: MessageEvent) => {
      if (stopped) return;
      let event: LiveEvent;
      try {
        event = JSON.parse(String(message.data)) as LiveEvent;
      } catch {
        return;
      }
      if (event.type === 'connected') {
        failures = 0;
        onStatus('connected');
        // What happened while the connection was down was not heard
        if (wasConnected) changed();
        wasConnected = true;
      } else if (CHANGES.has(event.type)) {
        changed();
      }
    };

    ws.onclose = () => {
      if (socket === ws) socket = null;
      if (stopped) return;
      // Whatever closed it (a restart, the network, a session that ended): asking for the next ticket says
      // whether the person is still signed in
      again();
    };
  }

  onStatus('connecting');
  void open();

  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVisibility);
    if (retry) clearTimeout(retry);
    if (settle) clearTimeout(settle);
    socket?.close(1000, 'Leaving');
    socket = null;
  };
}

const LiveContext = createContext<ConnectionStatus>('disconnected');

/** Holds the tab's connection while someone is signed in. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.userId ?? null;
  const [state, setState] = useState<{ for: string | null; status: ConnectionStatus }>({ for: null, status: 'disconnected' });

  useEffect(() => {
    if (!userId) return;
    return keepConnected((status) => setState({ for: userId, status }));
  }, [userId]);

  // A status belongs to the person it was reported for: signed out, or signed in as someone else, it is not theirs
  return <LiveContext.Provider value={userId && state.for === userId ? state.status : 'disconnected'}>{children}</LiveContext.Provider>;
}

/** Whether this tab is receiving the server's events. */
export function useLiveStatus(): ConnectionStatus {
  return useContext(LiveContext);
}
