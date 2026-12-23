/**
 * @module @recurrsive/cli/commands/notifications
 *
 * `recurrsive notifications` — notification channels on the server.
 *
 * Server endpoints:
 * - `GET  /api/v1/notifications/channels` — available channels
 * - `POST /api/v1/notifications/test`     — send a test message (admin role)
 * - `GET  /api/v1/notifications/history`  — last 50 notifications
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet, apiPost } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, error, success, bold, cyan, green, red, dim, table } from '../output/terminal.js';
import { wholeNumber } from '../options.js';

/** Slack is the channel events are posted to; other HTTP endpoints are webhooks (`recurrsive webhooks`). */
type ChannelType = 'slack';
const CHANNELS: ChannelType[] = ['slack'];

/** `GET /api/v1/notifications/channels` item. */
interface ChannelInfo {
  channel: ChannelType;
  description: string;
  configured: boolean;
  config_hint: string;
}

/** Notification history record. */
interface NotificationRecord {
  id: string;
  channel: ChannelType;
  message: string;
  sent_at: string;
  status: 'sent' | 'failed';
  error?: string;
}

/** `POST /api/v1/notifications/test` response (not enveloped). */
interface TestResult {
  status: 'sent' | 'failed';
  channel: ChannelType;
  message: string;
  error?: string;
}

/** Register the `notifications` command on the Commander program. */
export function registerNotificationsCommand(program: Command): void {
  const notif = program
    .command('notifications')
    .alias('notify')
    .description('Notification channel (Slack)');

  // ── notifications channels ──────────────────────────────────────────
  notif
    .command('channels')
    .description('List notification channels and whether they are configured')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let channels: ChannelInfo[];
      try {
        channels = await apiGet<ChannelInfo[]>('/api/v1/notifications/channels');
      } catch (err) {
        reportApiError('Could not list channels', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(channels, null, 2));
        return;
      }
      header('Notification Channels');
      console.log(table(
        ['', 'Channel', 'Description', 'Configuration'],
        channels.map((c) => [c.configured ? green('●') : dim('○'), bold(c.channel), c.description, dim(c.config_hint)]),
      ));
      console.log('');
      info(`${dim('Send a test with')} ${cyan('recurrsive notifications test <channel> [--url <url>]')}`);
    });

  // ── notifications test ──────────────────────────────────────────────
  notif
    .command('test <channel>')
    .description('Send a test notification (admin role)')
    .option('--url <url>', 'Slack incoming-webhook URL to test (default: the server\'s SLACK_WEBHOOK_URL)')
    .option('--json', 'Output as JSON')
    .action(async (channel: string, opts: { url?: string; json?: boolean }) => {
      if (!CHANNELS.includes(channel as ChannelType)) {
        error(`Invalid channel "${channel}". Valid channels: ${CHANNELS.join(', ')}`);
        process.exitCode = 1;
        return;
      }
      const body: { channel: string; config?: { webhookUrl?: string } } = { channel };
      if (opts.url) body.config = { webhookUrl: opts.url };

      let result: TestResult;
      try {
        result = await apiPost<TestResult>('/api/v1/notifications/test', body);
      } catch (err) {
        reportApiError('Could not send the test notification', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
      } else if (result.status === 'sent') {
        success(`Test notification delivered on ${bold(channel)}.`);
      } else {
        error(`Delivery on ${bold(channel)} failed: ${result.error ?? 'no reason given'}`);
      }
      if (result.status !== 'sent') process.exitCode = 1;
    });

  // ── notifications history ───────────────────────────────────────────
  notif
    .command('history')
    .description('Show recent notifications')
    .option('--limit <n>', 'Maximum entries to show', wholeNumber(), 20)
    .option('--channel <type>', 'Only this channel')
    .option('--json', 'Output as JSON')
    .action(async (opts: { limit: number; channel?: string; json?: boolean }) => {
      let records: NotificationRecord[];
      try {
        records = await apiGet<NotificationRecord[]>('/api/v1/notifications/history');
      } catch (err) {
        reportApiError('Could not load notification history', err);
        return;
      }
      const shown = records
        .filter((r) => !opts.channel || r.channel === opts.channel)
        .slice(0, opts.limit);
      if (opts.json) {
        console.log(JSON.stringify(shown, null, 2));
        return;
      }
      header('Notification History');
      if (shown.length === 0) {
        info('No notifications recorded.');
        return;
      }
      console.log(table(
        ['', 'Sent at', 'Channel', 'Message', 'Error'],
        shown.map((r) => [
          r.status === 'sent' ? green('✔') : red('✖'),
          dim(r.sent_at),
          r.channel,
          r.message,
          r.error ? red(r.error) : '',
        ]),
      ));
      console.log('');
      info(dim(`Showing ${plural(shown.length, 'notification')}`));
    });
}
