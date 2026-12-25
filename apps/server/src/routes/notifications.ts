/**
 * @module @recurrsive/server/routes/notifications
 *
 * Notification management routes for inspecting available channels,
 * sending test notifications, and reviewing notification history.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { deliverNotification, MAX_HISTORY, recordNotification, type NotificationChannel, type NotificationRecord } from '../deliveries/notifications.js';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import * as Q from './query.js';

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
        description: 'Failed analyses, regressions and new critical or high opportunities, posted to Slack through an incoming webhook',
        configured: !!process.env['SLACK_WEBHOOK_URL'],
        config_hint: 'Set SLACK_WEBHOOK_URL on the server. For any other HTTP endpoint, add a webhook under Integrations → Webhooks.',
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
              webhookUrl: { type: 'string', maxLength: 2000, description: 'Where to send it: the server’s own when not given' },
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

    const testMessage = 'Test notification from Recurrsive';

    // Resolve the URL for delivery
    const config = body['config'] as Record<string, unknown> | undefined;
    const deliveryUrl = (config?.['webhookUrl'] as string | undefined) ?? process.env['SLACK_WEBHOOK_URL'];

    // Attempt delivery
    const delivery = await deliverNotification(
      channel as NotificationChannel,
      testMessage,
      deliveryUrl,
    );

    const record = await recordNotification(channel as NotificationChannel, testMessage, delivery);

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
   * The most recent notifications sent, newest first: `limit` of the last
   * {@link MAX_HISTORY} the server keeps (all of them by default).
   */
  app.get<{ Querystring: { limit: number } }>('/api/v1/notifications/history', {
    preHandler: [authMiddleware],
    schema: { querystring: Q.queryOf({ limit: Q.page(MAX_HISTORY, MAX_HISTORY).limit }) },
  }, async (request, reply) => {
    const recent = await store.recent<NotificationRecord>('notifications', request.query.limit);
    return reply.status(200).send({
      data: recent,
      total: await store.count('notifications'),
      max_retained: MAX_HISTORY,
    });
  });
}
