/**
 * @module @recurrsive/cli/commands/webhooks
 *
 * `recurrsive webhooks` — webhook integrations on the server.
 *
 * Server endpoints:
 * - `GET    /api/v1/webhooks`                 — list
 * - `POST   /api/v1/webhooks`                 — register (admin)
 * - `DELETE /api/v1/webhooks/{id}`            — remove (admin)
 * - `PATCH  /api/v1/webhooks/{id}`            — enable/disable (admin)
 * - `POST   /api/v1/webhooks/{id}/test`       — send a test delivery (admin)
 * - `GET    /api/v1/webhooks/{id}/deliveries` — delivery log
 * - `GET    /api/v1/webhooks/events`          — supported event types
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet, apiPost, apiPatch, apiDelete } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, success, error, bold, cyan, green, red, dim, table } from '../output/terminal.js';

/** Webhook as returned by the server: `signed` says whether deliveries carry a signature; the secret is never returned. */
interface Webhook {
  id: string;
  url: string;
  events: string[];
  active: boolean;
  signed: boolean;
  created_at: string;
  last_delivery_at?: string;
  delivery_count: number;
  failure_count: number;
}

/** `POST /api/v1/webhooks/{id}/test` data. */
interface TestDelivery {
  delivered: boolean;
  webhook_id: string;
  delivery?: { success: boolean; status_code?: number; duration_ms: number; error?: string };
}

/** Delivery log entry. */
interface DeliveryLogEntry {
  webhook_id: string;
  event: string;
  timestamp: string;
  status: 'success' | 'failure';
  response_code?: number;
  duration_ms?: number;
  error?: string;
}

/** Register the `webhooks` command on the Commander program. */
export function registerWebhooksCommand(program: Command): void {
  const hooks = program
    .command('webhooks')
    .description('Webhook integrations on the Recurrsive server');

  // ── webhooks list ──────────────────────────────────────────────────
  hooks
    .command('list')
    .description('List registered webhooks (admin role)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let list: Webhook[];
      try {
        list = await apiGet<Webhook[]>('/api/v1/webhooks');
      } catch (err) {
        reportApiError('Could not list webhooks', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(list, null, 2));
        return;
      }
      header('Registered Webhooks');
      if (list.length === 0) {
        info('No webhooks registered. Use `recurrsive webhooks add` to create one.');
        return;
      }
      console.log(table(
        ['ID', 'URL', 'Status', 'Signed', 'Events', 'Deliveries', 'Failures'],
        list.map((h) => [
          h.id,
          h.url.length > 40 ? `${h.url.slice(0, 40)}…` : h.url,
          h.active ? green('active') : red('inactive'),
          h.signed ? 'yes' : dim('no'),
          h.events.join(', '),
          String(h.delivery_count),
          h.failure_count > 0 ? red(String(h.failure_count)) : dim('0'),
        ]),
      ));
      console.log('');
      info(`${bold('Total')}: ${cyan(plural(list.length, 'webhook'))}`);
    });

  // ── webhooks add ───────────────────────────────────────────────────
  hooks
    .command('add')
    .description('Register a webhook (admin role)')
    .requiredOption('--url <url>', 'Public https URL that receives POSTed events')
    .requiredOption('--events <events>', 'Comma-separated event types (see `webhooks events`)')
    .option('--secret <secret>', 'HMAC secret used to sign payloads')
    .action(async (opts: { url: string; events: string; secret?: string }) => {
      const events = opts.events.split(',').map((e) => e.trim()).filter(Boolean);
      let hook: Webhook;
      try {
        hook = await apiPost<Webhook>('/api/v1/webhooks', {
          url: opts.url,
          events,
          ...(opts.secret ? { secret: opts.secret } : {}),
        });
      } catch (err) {
        reportApiError('Could not register the webhook', err);
        return;
      }
      header('Webhook Registered');
      info(`${bold('ID')}:     ${cyan(hook.id)}`);
      info(`${bold('URL')}:    ${hook.url}`);
      info(`${bold('Events')}: ${hook.events.join(', ')}`);
      info(`${bold('Status')}: ${hook.active ? green('active') : red('inactive')}`);
    });

  // ── webhooks remove ────────────────────────────────────────────────
  hooks
    .command('remove <id>')
    .description('Remove a webhook (admin role)')
    .action(async (id: string) => {
      try {
        await apiDelete(`/api/v1/webhooks/${encodeURIComponent(id)}`);
      } catch (err) {
        reportApiError(`Could not remove webhook ${id}`, err);
        return;
      }
      success(`Webhook ${cyan(id)} removed.`);
    });

  // ── webhooks enable / disable ──────────────────────────────────────
  for (const [name, active] of [['enable', true], ['disable', false]] as const) {
    hooks
      .command(`${name} <id>`)
      .description(`${active ? 'Enable' : 'Disable'} a webhook (admin role)`)
      .action(async (id: string) => {
        try {
          await apiPatch<Webhook>(`/api/v1/webhooks/${encodeURIComponent(id)}`, { active });
        } catch (err) {
          reportApiError(`Could not ${name} webhook ${id}`, err);
          return;
        }
        success(`Webhook ${cyan(id)} ${active ? 'enabled' : 'disabled'}.`);
      });
  }

  // ── webhooks test ──────────────────────────────────────────────────
  hooks
    .command('test <id>')
    .description('Send a test delivery to a webhook (admin role)')
    .action(async (id: string) => {
      let result: TestDelivery;
      try {
        result = await apiPost<TestDelivery>(`/api/v1/webhooks/${encodeURIComponent(id)}/test`);
      } catch (err) {
        reportApiError(`Could not test webhook ${id}`, err);
        return;
      }
      header('Test Delivery');
      const d = result.delivery;
      if (result.delivered) {
        success(`Delivered to ${cyan(id)}${d?.status_code ? ` (HTTP ${d.status_code}, ${d.duration_ms} ms)` : ''}.`);
      } else {
        error(`Delivery to ${cyan(id)} failed: ${d?.error ?? (d?.status_code ? `HTTP ${d.status_code}` : 'no reason given')}`);
        process.exitCode = 1;
      }
    });

  // ── webhooks deliveries ────────────────────────────────────────────
  hooks
    .command('deliveries <id>')
    .description('Show the delivery log of a webhook (admin role)')
    .option('--json', 'Output as JSON')
    .action(async (id: string, opts: { json?: boolean }) => {
      let log: DeliveryLogEntry[];
      try {
        log = await apiGet<DeliveryLogEntry[]>(`/api/v1/webhooks/${encodeURIComponent(id)}/deliveries`);
      } catch (err) {
        reportApiError(`Could not load deliveries for ${id}`, err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(log, null, 2));
        return;
      }
      header(`Deliveries: ${id}`);
      if (log.length === 0) {
        info('No deliveries recorded.');
        return;
      }
      console.log(table(
        ['Time', 'Event', 'Result', 'HTTP', 'ms', 'Error'],
        log.map((d) => [
          dim(d.timestamp),
          d.event,
          d.status === 'success' ? green('success') : red('failure'),
          d.response_code !== undefined ? String(d.response_code) : '',
          d.duration_ms !== undefined ? String(d.duration_ms) : '',
          d.error ?? '',
        ]),
      ));
    });

  // ── webhooks events ────────────────────────────────────────────────
  hooks
    .command('events')
    .description('List supported webhook event types (admin role)')
    .action(async () => {
      let events: Array<{ event: string; description: string }>;
      try {
        events = await apiGet<Array<{ event: string; description: string }>>('/api/v1/webhooks/events');
      } catch (err) {
        reportApiError('Could not list webhook events', err);
        return;
      }
      header('Supported Webhook Events');
      console.log(table(['Event', 'Description'], events.map((e) => [cyan(e.event), e.description])));
    });
}
