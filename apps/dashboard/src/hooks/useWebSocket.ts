/**
 * @module useWebSocket
 *
 * React hook for real-time events from the Recurrsive API server (`/ws`),
 * with reconnection (exponential backoff) and connection status.
 *
 * Authentication: the server accepts the session JWT only as a `?token=`
 * query parameter, and a Next.js route handler cannot proxy a WebSocket
 * upgrade. The session cookie is HttpOnly, so before each connection the
 * hook asks the dashboard for the token via `GET /api/auth/ws-token`, a
 * route that answers same-origin requests only (see
 * `lib/server/auth-handlers.ts#websocketToken`).
 *
 * @packageDocumentation
 */

'use client';

import { useState, useEffect, useRef, useCallback, type RefObject } from 'react';

/** WebSocket connection status. */
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'reconnecting';

/** Shape of a WebSocket event from the Recurrsive server. */
export interface WSEvent {
  type: string;
  timestamp: string;
  data: Record<string, unknown>;
}

/** Options for the useWebSocket hook. */
export interface UseWebSocketOptions {
  /**
   * WebSocket URL. Defaults to RECURRSIVE_WS_URL (from the dashboard at
   * runtime), else NEXT_PUBLIC_API_URL with ws(s):// and `/ws`.
   */
  url?: string;
  /** Event types to keep. If empty, all events are kept. */
  eventTypes?: string[];
  /** Whether to connect on mount. Defaults to true. */
  autoConnect?: boolean;
  /** Maximum reconnection attempts. Defaults to 10. */
  maxReconnectAttempts?: number;
  /** Base delay for reconnection backoff in ms. Defaults to 1000. */
  reconnectBaseDelay?: number;
}

/** Return value from the useWebSocket hook. */
export interface UseWebSocketReturn {
  status: ConnectionStatus;
  /** Most recent event received (matching the filter if set). */
  lastEvent: WSEvent | null;
  /** Events received during this session (newest first, capped at 100). */
  events: WSEvent[];
  /** Number of connected clients, when the server reports it. */
  clientCount: number;
  connect: () => void;
  disconnect: () => void;
  send: (data: Record<string, unknown>) => void;
}

/** ws(s)://<api host>/ws derived from NEXT_PUBLIC_API_URL (or same host in the browser). */
function getDefaultWsUrl(): string {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl) {
    return `${apiUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:').replace(/\/$/, '')}/ws`;
  }
  return 'ws://localhost:3000/ws';
}

/**
 * Ask the dashboard for the session token (same-origin route) and, when the
 * deployment sets RECURRSIVE_WS_URL, the socket URL; null when signed out.
 */
async function fetchSocketToken(): Promise<{ token: string; url: string | null } | null> {
  try {
    const res = await fetch('/api/auth/ws-token', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { token?: unknown; url?: unknown } };
    if (typeof body.data?.token !== 'string') return null;
    return { token: body.data.token, url: typeof body.data.url === 'string' && body.data.url ? body.data.url : null };
  } catch {
    return null;
  }
}

const MAX_EVENT_BUFFER = 100;
const DEFAULT_MAX_RECONNECT = 10;
const DEFAULT_RECONNECT_DELAY = 1000;
/** Close codes after which reconnecting cannot help (normal close, auth rejected). */
const FINAL_CLOSE_CODES = new Set([1000, 4001]);

interface SocketContext {
  refs: {
    ws: RefObject<WebSocket | null>;
    attempts: RefObject<number>;
    timer: RefObject<ReturnType<typeof setTimeout> | null>;
    generation: RefObject<number>;
    mounted: RefObject<boolean>;
    eventTypes: RefObject<string[]>;
    config: RefObject<{ url: string; maxReconnectAttempts: number; reconnectBaseDelay: number }>;
  };
  setStatus: (s: ConnectionStatus) => void;
  setClientCount: (n: number) => void;
  setLastEvent: (e: WSEvent) => void;
  setEvents: (update: (prev: WSEvent[]) => WSEvent[]) => void;
}

/**
 * Fetch a token, then open the socket; on an unexpected close, schedule a
 * reconnect with exponential backoff. `generation` invalidates attempts
 * started before a disconnect or unmount.
 */
async function openSocket(ctx: SocketContext, generation: number): Promise<void> {
  const { refs } = ctx;
  const stale = () => !refs.mounted.current || generation !== refs.generation.current;
  const grant = await fetchSocketToken();
  if (stale()) return;
  if (!grant) {
    ctx.setStatus('disconnected');
    return;
  }

  const { token } = grant;
  const url = grant.url ?? refs.config.current.url;
  let ws: WebSocket;
  try {
    ws = new WebSocket(`${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`);
  } catch {
    ctx.setStatus('disconnected');
    return;
  }
  refs.ws.current = ws;

  ws.onopen = () => {
    if (stale()) return;
    refs.attempts.current = 0;
    ctx.setStatus('connected');
    ws.send(JSON.stringify({ type: 'subscribe' }));
  };

  ws.onmessage = (message: MessageEvent) => {
    if (!refs.mounted.current) return;
    let event: WSEvent;
    try {
      event = JSON.parse(String(message.data)) as WSEvent;
    } catch {
      return; // ignore malformed messages
    }
    if (typeof event.data?.['clients'] === 'number') ctx.setClientCount(event.data['clients'] as number);
    const filter = refs.eventTypes.current;
    if (filter.length > 0 && !filter.includes(event.type)) return;
    ctx.setLastEvent(event);
    ctx.setEvents((prev) => [event, ...prev].slice(0, MAX_EVENT_BUFFER));
  };

  ws.onclose = (close: CloseEvent) => {
    if (refs.ws.current === ws) refs.ws.current = null;
    if (stale()) return;
    const { maxReconnectAttempts, reconnectBaseDelay } = refs.config.current;
    if (FINAL_CLOSE_CODES.has(close.code) || refs.attempts.current >= maxReconnectAttempts) {
      ctx.setStatus('disconnected');
      return;
    }
    ctx.setStatus('reconnecting');
    const delay = Math.min(reconnectBaseDelay * 2 ** refs.attempts.current, 30_000);
    refs.attempts.current += 1;
    refs.timer.current = setTimeout(() => {
      void openSocket(ctx, generation);
    }, delay);
  };
}

export function useWebSocket(options: UseWebSocketOptions = {}): UseWebSocketReturn {
  const {
    url = getDefaultWsUrl(),
    eventTypes = [],
    autoConnect = true,
    maxReconnectAttempts = DEFAULT_MAX_RECONNECT,
    reconnectBaseDelay = DEFAULT_RECONNECT_DELAY,
  } = options;

  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [lastEvent, setLastEvent] = useState<WSEvent | null>(null);
  const [events, setEvents] = useState<WSEvent[]>([]);
  const [clientCount, setClientCount] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const attemptsRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const eventTypesRef = useRef(eventTypes);
  const configRef = useRef({ url, maxReconnectAttempts, reconnectBaseDelay });

  useEffect(() => {
    eventTypesRef.current = eventTypes;
    configRef.current = { url, maxReconnectAttempts, reconnectBaseDelay };
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    const ws = wsRef.current;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    clearTimer();
    attemptsRef.current = 0;
    const generation = ++generationRef.current;
    setStatus('connecting');
    void openSocket(
      {
        refs: { ws: wsRef, attempts: attemptsRef, timer: timerRef, generation: generationRef, mounted: mountedRef, eventTypes: eventTypesRef, config: configRef },
        setStatus,
        setClientCount,
        setLastEvent,
        setEvents,
      },
      generation,
    );
  }, [clearTimer]);

  const disconnect = useCallback(() => {
    clearTimer();
    generationRef.current += 1;
    wsRef.current?.close(1000, 'Client disconnect');
    wsRef.current = null;
    if (mountedRef.current) setStatus('disconnected');
  }, [clearTimer]);

  const send = useCallback((data: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(data));
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let started = false;
    if (autoConnect) {
      // Deferred so the 'connecting' state update happens outside the effect body.
      const t = setTimeout(() => {
        started = true;
        connect();
      }, 0);
      return () => {
        clearTimeout(t);
        mountedRef.current = false;
        generationRef.current += 1;
        clearTimer();
        if (started) wsRef.current?.close(1000, 'Component unmount');
        wsRef.current = null;
      };
    }
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      clearTimer();
      wsRef.current?.close(1000, 'Component unmount');
      wsRef.current = null;
    };
  }, [autoConnect, connect, clearTimer]);

  return { status, lastEvent, events, clientCount, connect, disconnect, send };
}
