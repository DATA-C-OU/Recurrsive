/**
 * @module @recurrsive/mcp/tools/webhooks
 *
 * Webhooks on the Recurrsive server. Server-backed: needs RECURRSIVE_API_URL
 * and credentials; registering and managing need an admin's.
 *
 * - `list_webhooks` — registered webhooks with their delivery counts
 * - `register_webhook` — register a URL for some of the server's events
 * - `manage_webhook` — send a test event to, enable, disable or delete a webhook
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiDelete, apiGetList, apiPatch, apiPost, apiErrorResult } from '../api.js';
import { WEBHOOK_EVENTS, type Webhook } from '../server-types.js';
import { jsonResult } from './result.js';
import { defineTool, onServer } from './define.js';

/**
 * Register the webhook tools on the MCP server.
 *
 * @param server - The MCP server instance.
 */
export function registerWebhookTools(server: McpServer): void {
  defineTool(
    server,
    'list_webhooks',
    onServer('admin'),
    'List the webhooks registered on the Recurrsive server: URL, subscribed events, whether active, whether ' +
    'deliveries are signed, deliveries, failures and last successful delivery. A signing secret is never returned. ' +
    'Requires an admin\'s API key: a webhook\'s address often carries a token.',
    {},
    async () => {
      try {
        const { items, total } = await apiGetList<Webhook>('/api/v1/webhooks');
        return jsonResult({ webhooks: items, total });
      } catch (error) {
        return apiErrorResult(error, 'list webhooks');
      }
    },
  );

  defineTool(
    server,
    'register_webhook',
    onServer('admin', 'writes', 'reaches out'),
    'Register a webhook on the Recurrsive server: it POSTs a JSON payload to the URL when a subscribed event happens ' +
    '(signed with HMAC-SHA256 when a secret is given). The URL must resolve to a public address. Requires an admin\'s ' +
    'credentials.',
    {
      url: z.url().describe('URL that receives the POST requests'),
      events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).describe('Events to subscribe to'),
      secret: z.string().min(1).optional().describe('Secret for the HMAC-SHA256 payload signature'),
    },
    async ({ url, events, secret }) => {
      try {
        const hook = await apiPost<Webhook>('/api/v1/webhooks', { url, events, ...(secret ? { secret } : {}) });
        return jsonResult(hook);
      } catch (error) {
        return apiErrorResult(error, 'register the webhook');
      }
    },
  );

  defineTool(
    server,
    'manage_webhook',
    onServer('admin', 'removes', 'reaches out'),
    'Act on a webhook registered on the Recurrsive server: "test" sends it a test event now and reports the ' +
    'delivery; "enable" and "disable" switch it on or off; "delete" removes it. Requires an admin\'s credentials.',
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
  );
}
