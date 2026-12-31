/**
 * @module server/ws/events
 *
 * The event stream's listeners. Every event a project emits (an analysis
 * starting, progressing, finishing or failing; a decision on an opportunity)
 * is sent to every connected client. The stream goes one way: what a client
 * sends is not read.
 *
 * A listener is someone signed in. Every half minute the server checks that
 * each one still is (the session or API key the socket was opened with, and
 * the account behind it) and closes the sockets of those who are not, so
 * signing out, a revoked session or a disabled account ends the stream too.
 *
 * Each open socket holds memory and is written to on every event, so their
 * number is bounded: MAX_SOCKETS_PER_ACCOUNT per account (default
 * 20: a person's tabs, a script or two) and MAX_SOCKETS on the
 * server (default 1000). One more is closed at once with code 4029 and a
 * reason saying which limit; the others are untouched.
 */

import type { WebSocket } from '@fastify/websocket';
import { PRODUCT, createLogger, nowISO } from '#core';
import type { WSEvent } from '../events/bus.js';
import { principalIsCurrent, type SocketPrincipal } from './tickets.js';
import { limit } from '../config/limits.js';

const logger = createLogger({ context: { component: 'server:ws' } });

/** Close code for "not signed in (any more)": a client must not reconnect with what it has. */
export const CLOSE_UNAUTHENTICATED = 4001;
/** Close code for "too many connections" (as HTTP 429): one of the limits on open sockets is reached. */
export const CLOSE_TOO_MANY = 4029;

/** The first message on a socket: the stream is open and events follow as they happen. */
export interface ConnectedMessage {
  type: 'connected';
  timestamp: string;
  data: Record<string, never>;
}

interface Listener {
  principal: SocketPrincipal;
  /** Whether it answered the last ping. */
  alive: boolean;
}

const listeners = new Map<WebSocket, Listener>();

let heartbeat: ReturnType<typeof setInterval> | null = null;
let heartbeatMs = 30_000;

// recurrsive-ignore architecture.unused-export -- a seam for the tests: what it resets or shows is this module's own state, which nothing else reaches
/** How often listeners are pinged and their sign-in checked (tests shorten it). */
export function setHeartbeatMs(ms: number): void {
  heartbeatMs = ms;
  if (heartbeat) {
    stopHeartbeat();
    if (listeners.size > 0) startHeartbeat();
  }
}

/**
 * Why one more socket for this account may not open, or null when it may:
 * the server's limit, then the account's.
 */
export function admissionRefusal(principal: SocketPrincipal): string | null {
  const max = limit('maxSockets');
  if (listeners.size >= max) return `The server has ${max} event stream${max === 1 ? '' : 's'} open, its limit (${PRODUCT.setting('MAX_SOCKETS')}); try again later`;
  const perAccount = limit('maxSocketsPerAccount');
  let mine = 0;
  for (const l of listeners.values()) if (l.principal.userId === principal.userId) mine++;
  if (mine >= perAccount) return `This account has ${perAccount} event stream${perAccount === 1 ? '' : 's'} open, its limit (${PRODUCT.setting('MAX_SOCKETS_PER_ACCOUNT')}); close one first`;
  return null;
}

/**
 * Add a listener whose ticket was accepted, unless a limit on open sockets
 * is reached: the socket is then closed with {@link CLOSE_TOO_MANY} and the
 * reason. Returns whether it was added.
 */
export function registerClient(socket: WebSocket, principal: SocketPrincipal): boolean {
  const refusal = admissionRefusal(principal);
  if (refusal) {
    logger.warn(`Event stream refused for ${principal.userId}: ${refusal}`);
    socket.close(CLOSE_TOO_MANY, refusal);
    return false;
  }
  listeners.set(socket, { principal, alive: true });
  if (listeners.size === 1) startHeartbeat();
  logger.info(`Event stream opened for ${principal.userId} (listeners: ${listeners.size})`);

  const hello: ConnectedMessage = { type: 'connected', timestamp: nowISO(), data: {} };
  send(socket, hello);

  socket.on('pong', () => {
    const listener = listeners.get(socket);
    if (listener) listener.alive = true;
  });
  socket.on('close', () => remove(socket));
  socket.on('error', (err: Error) => {
    logger.warn(`Event stream error: ${err.message}`);
    remove(socket);
  });
  return true;
}

/** Send an event to every listener. */
export function broadcastEvent(event: WSEvent): void {
  const text = JSON.stringify(event);
  for (const socket of listeners.keys()) {
    if (socket.readyState !== socket.OPEN) {
      remove(socket);
      continue;
    }
    try {
      socket.send(text);
    } catch {
      remove(socket);
    }
  }
}

// recurrsive-ignore architecture.unused-export -- a seam for the tests: what it resets or shows is this module's own state, which nothing else reaches
/** How many sockets are listening. */
export function listenerCount(): number {
  return listeners.size;
}

function send(socket: WebSocket, message: WSEvent | ConnectedMessage): void {
  if (socket.readyState !== socket.OPEN) return;
  try {
    socket.send(JSON.stringify(message));
  } catch (err) {
    logger.warn(`Could not send to a listener: ${err instanceof Error ? err.message : String(err)}`);
    remove(socket);
  }
}

function remove(socket: WebSocket): void {
  if (!listeners.delete(socket)) return;
  if (listeners.size === 0) stopHeartbeat();
}

/**
 * One round: a listener that did not answer the last ping is gone; one whose
 * sign-in has ended is closed; the rest are pinged again.
 */
export async function checkListeners(): Promise<void> {
  for (const [socket, listener] of [...listeners]) {
    if (!listener.alive) {
      remove(socket);
      socket.terminate();
      continue;
    }
    let current: boolean;
    try {
      current = await principalIsCurrent(listener.principal);
    } catch (err) {
      // The store could not say: keep the listener and ask again next round
      logger.warn(`Could not check a listener's sign-in: ${err instanceof Error ? err.message : String(err)}`);
      current = true;
    }
    if (!current) {
      remove(socket);
      socket.close(CLOSE_UNAUTHENTICATED, 'Signed out');
      continue;
    }
    listener.alive = false;
    try {
      socket.ping();
    } catch {
      remove(socket);
    }
  }
}

function startHeartbeat(): void {
  if (heartbeat) return;
  heartbeat = setInterval(() => void checkListeners(), heartbeatMs);
  heartbeat.unref();
}

function stopHeartbeat(): void {
  if (!heartbeat) return;
  clearInterval(heartbeat);
  heartbeat = null;
}
