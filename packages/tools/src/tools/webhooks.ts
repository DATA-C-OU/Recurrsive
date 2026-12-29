/**
 * Webhooks on the server; they are its admins'.
 *
 * - `list_webhooks` — registered webhooks with their delivery counts
 * - `add_webhook` — have the server post what happens to a channel or a system
 * - `manage_webhook` — send a test event to, enable, disable or delete a webhook
 */

import { z } from 'zod';
import { apiDelete, apiGetList, apiPatch, apiPost, apiErrorResult } from '../api.js';
import { WEBHOOK_EVENTS, WEBHOOK_FORMATS, type Webhook } from '../server-types.js';
import { jsonResult } from './result.js';
import { defineTool, onServer, type Toolbox } from './define.js';
import { PRODUCT } from '#core';

/**
 * Put the webhook tools in a box.
 *
 * @param box - Where they are put.
 */
export function registerWebhookTools(box: Toolbox): void {
  defineTool(
    box,
    'list_webhooks',
    onServer('admin'),
    `List the webhooks registered on the ${PRODUCT.name} server: where each posts, what it is sent (in a sentence, and as ` +
    'events, projects and severity), whether active, whether signed, deliveries, failures and how the latest went. Neither ' +
    'the secret nor the part of an address that would let anyone post there is returned.',
    {},
    async () => {
      try {
        const { items, total } = await apiGetList<Webhook>('/api/v1/webhooks');
        return jsonResult({ webhooks: items, total });
      } catch (error) {
        return apiErrorResult(error, 'list webhooks');
      }
    },
    () => 'The webhooks',
  );

  defineTool(
    box,
    'add_webhook',
    onServer('admin', 'writes', 'reaches out'),
    `Have the ${PRODUCT.name} server post what happens to an address: an incoming webhook of Slack, Microsoft Teams, Google ` +
    'Chat or Discord, which gets messages about what somebody has something to do about, or a URL of your own, which gets ' +
    'every event as JSON. The address alone is enough. It is sent a test at once, and last_delivery says how that went. ' +
    'It must resolve to a public address.',
    {
      url: z.url().describe('Where it posts'),
      events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional().describe('The events it is sent, when not those it is sent by default'),
      min_severity: z.enum(['critical', 'high', 'medium', 'low', 'info']).optional().describe('The least severe of the new or grown opportunities it is sent (default: high in a channel, info for a system)'),
      projects: z.array(z.string().min(1)).min(1).optional().describe('The projects it is about, by id or slug (default: every one)'),
      format: z.enum(WEBHOOK_FORMATS).optional().describe('What it posts (default: that of the service the address is one of)'),
      secret: z.string().min(1).optional().describe('Signs every delivery of JSON with HMAC-SHA256'),
    },
    async (asked) => {
      try {
        return jsonResult(await apiPost<Webhook>('/api/v1/webhooks', asked));
      } catch (error) {
        return apiErrorResult(error, 'register the webhook');
      }
    },
    ({ url }) => `Post what happens to ${new URL(url).host}`,
  );

  defineTool(
    box,
    'manage_webhook',
    onServer('admin', 'removes', 'reaches out'),
    `Act on a webhook registered on the ${PRODUCT.name} server: "test" sends it a test event now and reports the ` +
    'delivery; "enable" and "disable" switch it on or off; "delete" removes it.',
    {
      webhook_id: z.string().min(1).describe('Webhook ID from list_webhooks, e.g. wh_000001'),
      action: z.enum(['test', 'enable', 'disable', 'delete']).describe('What to do'),
    },
    async ({ webhook_id, action }) => {
      const path = `/api/v1/webhooks/${encodeURIComponent(webhook_id)}`;
      try {
        switch (action) {
          case 'test':
            return jsonResult(await apiPost<unknown>(`${path}/test`));
          case 'enable':
          case 'disable':
            return jsonResult(await apiPatch<Webhook>(path, { active: action === 'enable' }));
          case 'delete':
            return jsonResult(await apiDelete<unknown>(path));
        }
      } catch (error) {
        return apiErrorResult(error, `${action} webhook ${webhook_id}`);
      }
    },
    ({ webhook_id: id, action }) => `${{ test: 'Send a test to', enable: 'Turn on', disable: 'Turn off', delete: 'Delete' }[action]} the webhook ${id}`,
  );
}
