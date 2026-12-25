/**
 * @module @recurrsive/server/deliveries/notifications
 *
 * Posting a notification to Slack and keeping what came of it, which the
 * API lists (`routes/notifications.ts`).
 *
 * @packageDocumentation
 */

import { randomBytes } from 'node:crypto';
import { safeFetch } from '../security/outbound.js';
import { store } from '../store.js';

/**
 * The notification channel: Slack, where analysis events are posted
 * (dispatch.ts). Custom HTTP endpoints are webhooks (webhooks.ts).
 */
export type NotificationChannel = 'slack';

/** A record of a sent notification. */
export interface NotificationRecord {
  /** Unique notification ID. */
  id: string;
  /** Channel the notification was sent on. */
  channel: NotificationChannel;
  /** Notification message content. */
  message: string;
  /** ISO timestamp of when the notification was sent. */
  sent_at: string;
  /** Delivery status. */
  status: 'sent' | 'failed';
  /** Optional error message if delivery failed. */
  error?: string;
}

/** Notifications the server keeps, the latest. */
export const MAX_HISTORY = 50;

async function generateNotificationId(): Promise<string> {
  return `notif_${randomBytes(8).toString('hex')}`;
}

/** Record a sent (or failed) notification in the history shown by the API. */
export async function recordNotification(channel: NotificationChannel, message: string, delivery: { success: boolean; error?: string }): Promise<NotificationRecord> {
  const record: NotificationRecord = {
    id: await generateNotificationId(),
    channel,
    message,
    sent_at: new Date().toISOString(),
    status: delivery.success ? 'sent' : 'failed',
    ...(delivery.error ? { error: delivery.error } : {}),
  };
  await store.append<NotificationRecord>('notifications', record);
  await store.trim('notifications', MAX_HISTORY);
  return record;
}

/** Result of attempting to deliver a notification. */
interface DeliveryResult {
  /** Whether the delivery succeeded. */
  success: boolean;
  /** HTTP status code from the remote, if applicable. */
  statusCode?: number;
  /** Error message if delivery failed. */
  error?: string;
}

/**
 * Post a message to a Slack incoming webhook (`{ text }`), through the
 * outbound guard, with a 5-second timeout.
 *
 * @param _channel - The channel (Slack).
 * @param message - The message to deliver.
 * @param url     - The Slack incoming-webhook URL.
 * @returns A DeliveryResult indicating success or failure.
 */
export async function deliverNotification(
  _channel: NotificationChannel,
  message: string,
  url?: string,
): Promise<DeliveryResult> {
  if (!url) {
    return { success: false, error: 'No URL configured for channel' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);

  try {
    const body = JSON.stringify({ text: message });

    const res = await safeFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: controller.signal,
    });

    return {
      success: res.ok,
      statusCode: res.status,
      error: res.ok ? undefined : `HTTP ${res.status} ${res.statusText}`,
    };
  } catch (err: unknown) {
    const message =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'Request timed out (5s)'
        : err instanceof Error
          ? err.message
          : String(err);
    return { success: false, error: message };
  } finally {
    clearTimeout(timeout);
  }
}
