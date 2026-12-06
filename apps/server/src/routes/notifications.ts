/**
 * @module @recurrsive/server/routes/notifications
 *
 * Notification management routes for inspecting available channels,
 * sending test notifications, and reviewing notification history.
 *
 * @packageDocumentation
 */

import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { safeFetch } from '../security/outbound.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * The notification channel: Slack, where analysis events are posted
 * (events/dispatch.ts). Custom HTTP endpoints are webhooks (routes/webhooks.ts).
 */
export type NotificationChannel = 'slack';

/** A record of a sent notification. */
export interface NotificationRecord {
  /** Unique notification ID. */
  id: string;
  /** Channel the notification was sent on ("console" or "http" in records kept from before Slack was the only one). */
  channel: string;
  /** Notification message content. */
  message: string;
  /** ISO timestamp of when the notification was sent. */
  sent_at: string;
  /** Delivery status. */
  status: 'sent' | 'failed';
  /** Optional error message if delivery failed. */
  error?: string;
}

/** Channel configuration status. */
export interface ChannelInfo {
  /** Channel name. */
  channel: NotificationChannel;
  /** Human-readable description. */
  description: string;
  /** Whether the channel is configured and available. */
  configured: boolean;
  /** Configuration hints for the channel. */
  config_hint: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_HISTORY = 50;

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

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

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


/**
 * Register notification management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerNotificationRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/notifications/channels
   *
   * Return available notification channels with their configuration status.
   */
  app.get('/api/v1/notifications/channels', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const channels: ChannelInfo[] = [
      {
        channel: 'slack',
        description: 'Analysis results and failures, posted to a Slack channel through an incoming webhook',
        configured: !!process.env['SLACK_WEBHOOK_URL'],
        config_hint: 'Set SLACK_WEBHOOK_URL on the server. For any other HTTP endpoint, add a webhook under Settings → Webhooks.',
      },
    ];

    return reply.status(200).send({
      data: channels,
      total: channels.length,
    });
  });

  /**
   * POST /api/v1/notifications/test
   *
   * Send a test notification on a specified channel.
   *
   * Body:
   * - channel: 'slack' (required)
   * - config: { webhookUrl?: string } (optional; defaults to SLACK_WEBHOOK_URL)
   */
  app.post<{
    Body: {
      channel: NotificationChannel;
      config?: { webhookUrl?: string };
    };
  }>('/api/v1/notifications/test', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        required: ['channel'],
        properties: {
          channel: { type: 'string', enum: ['slack'] },
          config: {
            type: 'object',
            additionalProperties: false,
            properties: {
              webhookUrl: { type: 'string', maxLength: 2000 },
            },
          },
        },
      },
    },
  }, async (request, reply) => {
    const body = request.body as Record<string, unknown> | null;

    if (!body || typeof body !== 'object') {
      return reply.status(400).send({
        error: 'Invalid request',
        message: 'Request body must be a JSON object.',
      });
    }

    const channel = body['channel'] as string | undefined;
    const validChannels: NotificationChannel[] = ['slack'];

    if (!channel || typeof channel !== 'string') {
      return reply.status(400).send({
        error: 'Invalid request',
        message: 'channel is required and must be a string.',
      });
    }

    if (!validChannels.includes(channel as NotificationChannel)) {
      return reply.status(400).send({
        error: 'Invalid channel',
        message: `Unknown channel: ${channel}. Valid channels: ${validChannels.join(', ')}`,
        valid_channels: validChannels,
      });
    }

    const id = await generateNotificationId();
    const testMessage = 'Test notification sent successfully';
    const now = new Date().toISOString();

    // Resolve the URL for delivery
    const config = body['config'] as Record<string, unknown> | undefined;
    const deliveryUrl = (config?.['webhookUrl'] as string | undefined) ?? process.env['SLACK_WEBHOOK_URL'];

    // Attempt delivery
    const delivery = await deliverNotification(
      channel as NotificationChannel,
      testMessage,
      deliveryUrl,
    );

    const record: NotificationRecord = {
      id,
      channel: channel as NotificationChannel,
      message: testMessage,
      sent_at: now,
      status: delivery.success ? 'sent' : 'failed',
      ...(delivery.error ? { error: delivery.error } : {}),
    };

    // Append to store and trim to MAX_HISTORY
    await store.append<NotificationRecord>('notifications', record);
    await store.trim('notifications', MAX_HISTORY);

    return reply.status(200).send({
      status: record.status,
      channel,
      message: testMessage,
      ...(delivery.error ? { error: delivery.error } : {}),
    });
  });

  /**
   * GET /api/v1/notifications/history
   *
   * Return recent notification history (last 50 notifications).
   */
  app.get('/api/v1/notifications/history', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const recent = await store.recent<NotificationRecord>('notifications', MAX_HISTORY);
    return reply.status(200).send({
      data: recent,
      total: await store.count('notifications'),
      max_retained: MAX_HISTORY,
    });
  });

  /**
   * GET /api/v1/notifications
   *
   * Return list of notifications. Alias for /notifications/history
   * with a simplified response shape.
   */
  app.get('/api/v1/notifications', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const recent = await store.recent<NotificationRecord>('notifications', MAX_HISTORY);
    return reply.status(200).send({
      data: recent,
      total: await store.count('notifications'),
    });
  });
}
