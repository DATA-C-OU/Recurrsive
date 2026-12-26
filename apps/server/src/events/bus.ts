/**
 * The events the server emits about its projects: an analysis's progress and
 * outcome, an opportunity that changed. The dashboards listening over
 * WebSocket get each one (../ws/index.ts sets how), and so does whoever
 * subscribed (webhooks, ../deliveries/dispatch.ts).
 */

import { createLogger } from '@recurrsive/core';

const logger = createLogger({ context: { component: 'server:events' } });

/** WebSocket event types. */
export type WSEventType =
  | 'analysis:started'
  | 'analysis:progress'
  | 'analysis:finding'
  | 'analysis:complete'
  | 'analysis:error'
  | 'opportunity:updated'
  | 'opportunity:issue'
  | 'opportunity:fix';

/** Shape of a WebSocket event payload. */
export interface WSEvent {
  type: WSEventType;
  timestamp: string;
  data: Record<string, unknown>;
  /** The project the event is about (its record id once registered). */
  project?: { id: string | null; name: string };
}

/** Callback for broadcasting WebSocket events. */
export type WSBroadcast = (event: WSEvent) => void;

let wsBroadcast: WSBroadcast | null = null;
const eventListeners = new Set<(event: WSEvent) => void>();

/** Set the WebSocket broadcast function (one for the whole server). */
export function setWSBroadcast(broadcast: WSBroadcast | null): void {
  wsBroadcast = broadcast;
}

/** Subscribe to every event any project emits (webhooks). Returns an unsubscribe function. */
export function onServerEvent(listener: (event: WSEvent) => void): () => void {
  eventListeners.add(listener);
  return () => eventListeners.delete(listener);
}

/** Send an event to the dashboards that listen and to every subscriber: one that fails keeps it from no other. */
export function emit(event: WSEvent): void {
  if (wsBroadcast) wsBroadcast(event);
  for (const listener of eventListeners) {
    try {
      listener(event);
    } catch (err) {
      logger.warn(`Event listener failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
