/**
 * @module @recurrsive/cli/commands/audit
 *
 * `recurrsive audit` — the server's HTTP audit trail (admin role).
 *
 * Server endpoint: `GET /api/v1/audit` with optional filters `action`
 * (read|write|delete|auth|admin), `userId`, `method`, `status` (2xx…5xx),
 * `from`, `to` (ISO timestamps), `limit` (≤ 1000) and `offset`.
 *
 * @packageDocumentation
 */

import { plural, counted } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGetEnvelope } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, dim, table, green, yellow, red } from '../output/terminal.js';
import { wholeNumber } from '../options.js';

/** Audit event as returned by the server. */
interface AuditEvent {
  id: string;
  timestamp: string;
  userId?: string;
  username?: string;
  role?: string;
  method: string;
  url: string;
  statusCode: number;
  action: string;
  duration_ms: number;
  ip: string;
  userAgent: string;
  resourceType?: string;
  resourceId?: string;
}

interface FilterOptions {
  action?: string;
  user?: string;
  method?: string;
  status?: string;
  from?: string;
  to?: string;
}

function buildQuery(filters: FilterOptions, limit: number, offset = 0): string {
  const params = new URLSearchParams();
  if (filters.action) params.set('action', filters.action);
  if (filters.user) params.set('userId', filters.user);
  if (filters.method) params.set('method', filters.method.toUpperCase());
  if (filters.status) params.set('status', filters.status);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  params.set('limit', String(limit));
  if (offset > 0) params.set('offset', String(offset));
  return params.toString();
}

function statusColor(code: number): string {
  if (code >= 500) return red(String(code));
  if (code >= 400) return yellow(String(code));
  return green(String(code));
}

function withFilters(cmd: Command): Command {
  return cmd
    .option('--action <action>', 'Filter by action: read, write, delete, auth, admin')
    .option('--user <userId>', 'Filter by user ID')
    .option('--method <method>', 'Filter by HTTP method')
    .option('--status <class>', 'Filter by status class: 2xx, 3xx, 4xx, 5xx')
    .option('--from <iso>', 'Only events at or after this ISO timestamp')
    .option('--to <iso>', 'Only events at or before this ISO timestamp');
}

/** Register the `audit` command on the Commander program. */
export function registerAuditCommand(program: Command): void {
  const audit = program
    .command('audit')
    .description('View the server audit trail (admin role)');

  // ── audit list ─────────────────────────────────────────────────────
  withFilters(
    audit
      .command('list')
      .description('List audit events, newest first')
      .option('--limit <n>', 'Maximum events to show (≤ 1000)', wholeNumber({ max: 1000 }), 20)
      .option('--offset <n>', 'Skip this many events', wholeNumber({ min: 0 }), 0)
      .option('--json', 'Output as JSON'),
  ).action(async (opts: FilterOptions & { limit: number; offset: number; json?: boolean }) => {
    const { limit, offset } = opts;
    let events: AuditEvent[];
    let meta: Record<string, unknown>;
    try {
      ({ data: events, meta } = await apiGetEnvelope<AuditEvent[]>(`/api/v1/audit?${buildQuery(opts, limit, offset)}`));
    } catch (err) {
      reportApiError('Could not list audit events', err);
      return;
    }
    if (opts.json) {
      console.log(JSON.stringify(events, null, 2));
      return;
    }
    header('Audit Trail');
    if (events.length === 0) {
      info('No audit events match.');
      return;
    }
    console.log(table(
      ['Timestamp', 'User', 'Action', 'Request', 'Status', 'ms'],
      events.map((e) => [
        dim(e.timestamp),
        e.username ?? e.userId ?? dim('anonymous'),
        e.action,
        `${e.method} ${e.url}`,
        statusColor(e.statusCode),
        String(e.duration_ms),
      ]),
    ));
    console.log('');
    const total = typeof meta['total'] === 'number' ? meta['total'] : events.length;
    info(dim(`Showing ${counted(events.length)} of ${plural(total, 'matching event')}`));
  });

  // ── audit export ───────────────────────────────────────────────────
  withFilters(
    audit
      .command('export')
      .description('Print matching audit events (up to 1000) as JSON'),
  ).action(async (opts: FilterOptions) => {
    let events: AuditEvent[];
    let meta: Record<string, unknown>;
    try {
      ({ data: events, meta } = await apiGetEnvelope<AuditEvent[]>(`/api/v1/audit?${buildQuery(opts, 1000)}`));
    } catch (err) {
      reportApiError('Could not export audit events', err);
      return;
    }
    console.log(JSON.stringify({
      exported_at: new Date().toISOString(),
      total_matching: typeof meta['total'] === 'number' ? meta['total'] : events.length,
      event_count: events.length,
      events,
    }, null, 2));
  });
}
