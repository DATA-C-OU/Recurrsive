/**
 * @module @recurrsive/server/routes/webhooks
 *
 * Webhook management and event notification routes.
 *
 * Provides endpoints for registering webhook URLs, listing
 * registered hooks, and testing connectivity. Webhooks are
 * triggered on key platform events (analysis complete or failed,
 * opportunities created or updated, outcomes, reports).
 *
 * @packageDocumentation
 */

import { encryptSecret } from '../secret-box.js';
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import {
  type DeliveryLogEntry, deliverWebhook, signingSecret, WEBHOOK_EVENTS, type WebhookEvent, type WebhookPayload, type WebhookRegistration,
} from '../deliveries/webhooks.js';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { bodyOf } from './query.js';
import { assertPublicUrl } from '../security/outbound.js';

/** What a webhook is registered or changed with. */
const WEBHOOK_URL = { type: 'string', minLength: 1, maxLength: 2048, description: 'Where events are sent, an address the internet reaches' } as const;
const WEBHOOK_EVENT_LIST = { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: WEBHOOK_EVENTS }, description: 'The events it is sent' } as const;
const WEBHOOK_SECRET = { type: 'string', minLength: 1, maxLength: 512, description: 'Signs every delivery; stored encrypted and never returned' } as const;

/** A registration as the API returns it: whether deliveries are signed, never the secret or its ciphertext. */
export type PublicWebhook = Omit<WebhookRegistration, 'secretEnc'> & { signed: boolean };

export function publicWebhook(hook: WebhookRegistration): PublicWebhook {
  const { secretEnc, ...rest } = hook;
  return { ...rest, signed: Boolean(secretEnc) };
}

async function generateWebhookId(): Promise<string> {
  return `wh_${randomBytes(8).toString('hex')}`;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register webhook management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerWebhookRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/webhooks
   *
   * List all registered webhooks.
   */
  app.get('/api/v1/webhooks', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const hooks = await store.all<WebhookRegistration>('webhooks');

    return reply.status(200).send({
      data: hooks.map(publicWebhook),
      total: hooks.length,
    });
  });

  /**
   * POST /api/v1/webhooks
   *
   * Register a new webhook.
   *
   * Body:
   * - url: string (required) — Target URL
   * - events: string[] (required) — Event types to subscribe to
   * - secret: string (optional) — HMAC secret for signing payloads
   */
  app.post<{
    Body: {
      url: string;
      events: WebhookEvent[];
      secret?: string;
    };
  }>('/api/v1/webhooks', { preHandler: [authMiddleware], schema: { body: bodyOf({ url: WEBHOOK_URL, events: WEBHOOK_EVENT_LIST, secret: WEBHOOK_SECRET }, ['url', 'events']) } }, async (request, reply) => {
    const { url, events, secret } = request.body;

    // Prevents SSRF: resolves the host and refuses an address that is not public
    try {
      await assertPublicUrl(url);
    } catch (err) {
      return reply.status(400).send({ error: 'Invalid request', message: `url rejected: ${err instanceof Error ? err.message : String(err)}` });
    }

    const id = await generateWebhookId();
    const hook: WebhookRegistration = {
      id,
      url,
      events,
      active: true,
      ...(secret ? { secretEnc: encryptSecret(secret) } : {}),
      created_at: new Date().toISOString(),
      delivery_count: 0,
      failure_count: 0,
    };

    await store.set('webhooks', id, hook);

    return reply.status(201).send({
      data: publicWebhook(hook),
    });
  });

  /**
   * DELETE /api/v1/webhooks/:id
   *
   * Remove a registered webhook.
   */
  app.delete<{ Params: { id: string } }>(
    '/api/v1/webhooks/:id',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const { id } = request.params;

      if (!await store.has('webhooks', id)) {
        return reply.status(404).send({
          error: 'Not found',
          message: `Webhook ${id} not found.`,
        });
      }

      await store.delete('webhooks', id);
      // Its delivery log goes with it
      for (const [entryId, entry] of await store.entries<DeliveryLogEntry>('webhook_deliveries')) {
        if (entry.webhook_id === id) await store.delete('webhook_deliveries', entryId);
      }

      return reply.status(200).send({
        data: { id, deleted: true },
      });
    },
  );

  /**
   * PATCH /api/v1/webhooks/:id
   *
   * Update a webhook (toggle active, change events, update URL).
   */
  app.patch<{
    Params: { id: string };
    Body: {
      active?: boolean;
      events?: WebhookEvent[];
      url?: string;
    };
  }>('/api/v1/webhooks/:id', { preHandler: [authMiddleware], schema: { body: bodyOf({ active: { type: 'boolean', description: 'false pauses its deliveries' }, events: WEBHOOK_EVENT_LIST, url: WEBHOOK_URL }) } }, async (request, reply) => {
    const { id } = request.params;
    const hook = await store.get<WebhookRegistration>('webhooks', id);

    if (!hook) {
      return reply.status(404).send({
        error: 'Not found',
        message: `Webhook ${id} not found.`,
      });
    }

    const { active, events, url } = request.body;

    if (active !== undefined) hook.active = active;
    if (events !== undefined) hook.events = events;
    if (url !== undefined) {
      try {
        await assertPublicUrl(url);
      } catch (err) {
        return reply.status(400).send({ error: 'Invalid request', message: `url rejected: ${err instanceof Error ? err.message : String(err)}` });
      }
      hook.url = url;
    }

    await store.set('webhooks', id, hook);

    return reply.status(200).send({
      data: publicWebhook(hook),
    });
  });

  /**
   * POST /api/v1/webhooks/:id/test
   *
   * Send a test event to a registered webhook.
   */
  app.post<{ Params: { id: string } }>(
    '/api/v1/webhooks/:id/test',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const { id } = request.params;
      const hook = await store.get<WebhookRegistration>('webhooks', id);

      if (!hook) {
        return reply.status(404).send({
          error: 'Not found',
          message: `Webhook ${id} not found.`,
        });
      }

      const testPayload: WebhookPayload = {
        event: 'analysis.complete',
        timestamp: new Date().toISOString(),
        data: {
          test: true,
          webhook_id: id,
          message: 'This is a test delivery from Recurrsive.',
        },
      };

      // Actually deliver the payload over HTTP
      const result = await deliverWebhook(hook.url, signingSecret(hook), testPayload);

      // Update webhook counters
      hook.delivery_count++;
      if (result.success) {
        hook.last_delivery_at = new Date().toISOString();
      } else {
        hook.failure_count++;
      }
      await store.set('webhooks', id, hook);

      // Record delivery log
      const logEntry: DeliveryLogEntry = {
        webhook_id: id,
        event: 'analysis.complete',
        timestamp: new Date().toISOString(),
        status: result.success ? 'success' : 'failure',
        response_code: result.status_code,
        duration_ms: result.duration_ms,
        error: result.error,
      };
      await store.append('webhook_deliveries', logEntry);

      return reply.status(200).send({
        data: {
          delivered: result.success,
          webhook_id: id,
          payload: testPayload,
          delivery: result,
        },
      });
    },
  );

  /**
   * GET /api/v1/webhooks/:id/deliveries
   *
   * Get delivery history for a specific webhook.
   */
  app.get<{ Params: { id: string } }>(
    '/api/v1/webhooks/:id/deliveries',
    { preHandler: [authMiddleware] },
    async (request, reply) => {
      const { id } = request.params;

      if (!await store.has('webhooks', id)) {
        return reply.status(404).send({
          error: 'Not found',
          message: `Webhook ${id} not found.`,
        });
      }

      const allDeliveries = await store.all<DeliveryLogEntry>('webhook_deliveries');
      // As they are kept, the oldest first; read the other way round, as every record of the server is
      const history = allDeliveries.filter((d) => d.webhook_id === id).reverse();

      return reply.status(200).send({
        data: history,
        total: history.length,
      });
    },
  );

  /**
   * GET /api/v1/webhooks/events
   *
   * List all supported webhook event types.
   */
  app.get('/api/v1/webhooks/events', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.status(200).send({
      data: [
        { event: 'analysis.complete', description: 'An analysis run completed (counts, duration)' },
        { event: 'analysis.failed', description: 'An analysis run failed (error message)' },
        { event: 'opportunity.created', description: 'An analysis found opportunities that were not there before (one event per run, listing them)' },
        { event: 'opportunity.updated', description: 'Someone changed an opportunity\'s status (from, to, reason)' },
        { event: 'outcome.validated', description: 'Re-analysis confirmed an opportunity is fixed' },
        { event: 'outcome.regressed', description: 'A validated opportunity came back' },
        { event: 'outcome.grown', description: 'An open opportunity has more occurrences than at the analysis before (same rule, same version of Recurrsive)' },
        { event: 'report.generated', description: 'A scheduled report run produced its files (download URLs)' },
      ],
    });
  });
}
