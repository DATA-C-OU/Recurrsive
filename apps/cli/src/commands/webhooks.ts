/**
 * @module @recurrsive/cli/commands/webhooks
 *
 * `recurrsive webhooks`: where the server sends what happens, a channel in
 * Slack, Microsoft Teams, Google Chat or Discord, or a system of your own.
 *
 * Server endpoints (all of them an admin's):
 * - `GET    /api/v1/webhooks`                 — list
 * - `POST   /api/v1/webhooks`                 — register
 * - `PATCH  /api/v1/webhooks/{id}`            — change, enable, disable
 * - `DELETE /api/v1/webhooks/{id}`            — remove
 * - `POST   /api/v1/webhooks/{id}/test`       — send a test delivery
 * - `GET    /api/v1/webhooks/{id}/deliveries` — delivery log
 * - `GET    /api/v1/webhooks/events`          — the events a webhook may ask for
 * - `GET    /api/v1/webhooks/formats`         — the forms a delivery takes
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet, apiPost, apiPatch, apiDelete } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, success, error, bold, cyan, green, red, dim, table } from '../output/terminal.js';

/** A webhook as the server returns it: its address without what would let anyone post there, and never its secret. */
interface Webhook {
  id: string;
  address: string;
  /** What it posts: the event as `json`, or a message as a chat service takes it. */
  format: string;
  /** What it is sent, in a sentence. */
  sends: string;
  events: string[];
  min_severity: string;
  projects: Array<{ id: string; name: string; slug: string }> | null;
  active: boolean;
  signed: boolean;
  created_at: string;
  delivery_count: number;
  failure_count: number;
  last_delivery: { at: string; event: string; status: 'success' | 'failure'; error?: string } | null;
}

/** `POST /api/v1/webhooks/{id}/test` data. */
interface TestDelivery {
  webhook: Webhook;
  delivery: { success: boolean; status_code?: number; duration_ms: number; error?: string };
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

/** What `add` and `change` say of a webhook, beside its address. */
interface Settings {
  format?: string;
  events?: string;
  minSeverity?: string;
  projects?: string;
  secret?: string;
}

const names = (list: string): string[] => list.split(',').map((name) => name.trim()).filter(Boolean);

/** What was given, as the server takes it: what was not is left to it. */
const given = ({ format, events, minSeverity, projects, secret }: Settings): Record<string, unknown> => ({
  ...(format ? { format } : {}),
  ...(events ? { events: names(events) } : {}),
  ...(minSeverity ? { min_severity: minSeverity } : {}),
  ...(projects ? { projects: projects.trim() === 'all' ? null : names(projects) } : {}),
  ...(secret ? { secret } : {}),
});

/** The options that say what a webhook is sent, and how. */
const settings = (command: Command): Command => command
  .option('--events <events>', 'Comma-separated events (see `webhooks events`). Not said: a channel is told what somebody has something to do about, a system everything')
  .option('--min-severity <severity>', 'The least severe of the new or grown opportunities it is sent. Not said: high in a channel, all for a system')
  .option('--projects <projects>', 'Comma-separated projects it is about, by id or slug, or `all`')
  .option('--format <format>', 'json, slack, teams, google_chat or discord. Not said: that of the service the address is one of')
  .option('--secret <secret>', 'HMAC secret that signs every delivery of JSON');

/** How a webhook's latest delivery went. */
function lastDelivery({ last_delivery: last, delivery_count, failure_count }: Webhook): string {
  if (!last) return dim('nothing sent yet');
  const went = last.status === 'success' ? green(`${last.event} delivered`) : red(`${last.event} not delivered: ${last.error ?? 'no reason given'}`);
  return `${went} ${dim(`${last.at.slice(0, 16).replace('T', ' ')} · ${plural(delivery_count, 'delivery', 'deliveries')}, ${failure_count} failed`)}`;
}

function show(hook: Webhook): void {
  console.log(`  ${bold(hook.address)}  ${cyan(hook.id)}  ${dim([hook.format, hook.signed ? 'signed' : '', hook.active ? '' : 'paused'].filter(Boolean).join(' · '))}`);
  console.log(`     ${hook.sends}`);
  console.log(`     ${lastDelivery(hook)}`);
}

/** Register the `webhooks` command on the Commander program. */
export function registerWebhooksCommand(program: Command): void {
  const hooks = program
    .command('webhooks')
    .description('Where the server sends what happens: Slack, Microsoft Teams, Google Chat, Discord, or a system of your own');

  // ── webhooks list ──────────────────────────────────────────────────
  hooks
    .command('list')
    .description('List the webhooks: where each posts, what it is sent and how its latest delivery went (admin role)')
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
      header('Webhooks');
      if (list.length === 0) {
        info('None yet. `recurrsive webhooks add <address>` adds one: the address is enough.');
        return;
      }
      for (const hook of list) {
        show(hook);
        console.log('');
      }
      info(dim(plural(list.length, 'webhook')));
    });

  // ── webhooks add ───────────────────────────────────────────────────
  settings(hooks.command('add <address>').description('Post what happens to an address: an incoming webhook of Slack, Microsoft Teams, Google Chat or Discord, or a URL of your own. It is sent a test at once (admin role)'))
    .option('--json', 'Output as JSON')
    .action(async (address: string, opts: Settings & { json?: boolean }) => {
      let hook: Webhook;
      try {
        hook = await apiPost<Webhook>('/api/v1/webhooks', { url: address, ...given(opts) });
      } catch (err) {
        reportApiError('Could not add the webhook', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(hook, null, 2));
        return;
      }
      show(hook);
    });

  // ── webhooks change ────────────────────────────────────────────────
  settings(hooks.command('change <id>').description('Change what a webhook is sent, in which form, or where it posts; what is not given stays (admin role)'))
    .option('--url <address>', 'Post to another address')
    .action(async (id: string, opts: Settings & { url?: string }) => {
      const changes = { ...(opts.url ? { url: opts.url } : {}), ...given(opts) };
      if (Object.keys(changes).length === 0) {
        error('Say what to change: --events, --min-severity, --projects, --format, --secret or --url.');
        process.exitCode = 1;
        return;
      }
      try {
        show(await apiPatch<Webhook>(`/api/v1/webhooks/${encodeURIComponent(id)}`, changes));
      } catch (err) {
        reportApiError(`Could not change webhook ${id}`, err);
      }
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
      const { success: delivered, status_code, duration_ms, error: why } = result.delivery;
      if (delivered) {
        success(`Delivered to ${cyan(id)} (HTTP ${status_code}, ${duration_ms} ms).`);
      } else {
        error(`Delivery to ${cyan(id)} failed: ${why ?? 'no reason given'}`);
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
    .description('List the events a webhook may ask for, and the forms they are sent in (admin role)')
    .action(async () => {
      let events: Array<{ event: string; description: string }>;
      let formats: Array<{ format: string; name: string; events: string[]; min_severity: string }>;
      try {
        [events, formats] = await Promise.all([apiGet<typeof events>('/api/v1/webhooks/events'), apiGet<typeof formats>('/api/v1/webhooks/formats')]);
      } catch (err) {
        reportApiError('Could not list webhook events', err);
        return;
      }
      header('Events');
      console.log(table(['Event', 'When'], events.map((e) => [cyan(e.event), e.description])));
      console.log('');
      header('Forms, and what each is sent when nobody says');
      console.log(table(['Form', '', 'Events', 'Opportunities from'], formats.map((f) => [cyan(f.format), f.name, f.events.length === events.length ? 'every one' : f.events.join(', '), f.min_severity])));
    });
}
