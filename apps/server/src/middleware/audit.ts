/**
 * @module @recurrsive/server/middleware/audit
 *
 * Audit logging middleware for the Recurrsive API server.
 *
 * Registers a Fastify `onResponse` hook that captures request metadata,
 * authenticated user info, action classification, and timing for every
 * request. Events are persisted (newest AUDIT_MAX_EVENTS kept); credentials in
 * query strings are redacted before storage.
 *
 * @packageDocumentation
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createLogger, nowISO, generateId } from '@recurrsive/core';
import type { AuthUser } from './auth.js';
import { routeAccess, type Access } from './access.js';
import { store } from '../store.js';

const logger = createLogger({ context: { component: 'server:middleware:audit' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The kinds of request the audit trail tells apart. */
export const AUDIT_ACTIONS = ['read', 'write', 'delete', 'auth', 'admin'] as const;
/** Classified action derived from the HTTP method and URL. */
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** The groups of response status a filter takes. */
export const AUDIT_STATUS_GROUPS = ['2xx', '3xx', '4xx', '5xx'] as const;

/** A single audit log event. */
export interface AuditEvent {
  /** Unique event identifier. */
  id: string;
  /** ISO-8601 timestamp of when the request completed. */
  timestamp: string;
  /** Authenticated user ID, if present. */
  userId?: string;
  /** Authenticated username (derived from userId), if present. */
  username?: string;
  /** Authenticated user role, if present. */
  role?: string;
  /** HTTP method (GET, POST, PUT, PATCH, DELETE). */
  method: string;
  /** Request URL path. */
  url: string;
  /** HTTP response status code. */
  statusCode: number;
  /** Classified action. */
  action: AuditAction;
  /** Request duration in milliseconds. */
  duration_ms: number;
  /** Client IP address. */
  ip: string;
  /** Client User-Agent header. */
  userAgent: string;
  /** Extracted resource type from the URL, if applicable. */
  resourceType?: string;
  /** Extracted resource ID from the URL, if applicable. */
  resourceId?: string;
}

/** Filter options for querying audit events. */
/** What a request did: changed something (stored as a change), or only read. */
export const AUDIT_KINDS = ['changes', 'reads'] as const;

export interface AuditEventFilter {
  /** Filter by action type. */
  action?: AuditAction;
  /** Only the requests that changed something, or only the reads. */
  kind?: (typeof AUDIT_KINDS)[number];
  /** Filter by user ID. */
  userId?: string;
  /** Filter by HTTP method. */
  method?: string;
  /** Filter by status group ('2xx', '4xx', '5xx'). */
  status?: string;
  /** Filter events after this ISO timestamp (inclusive). */
  from?: string;
  /** Filter events before this ISO timestamp (inclusive). */
  to?: string;
  /** Maximum number of events to return (default 100, max 1000). */
  limit?: number;
  /** Offset for pagination (default 0). */
  offset?: number;
}

/** Aggregated audit statistics. */
export interface AuditStats {
  /** Total number of audit events in the buffer. */
  total: number;
  /** Event count grouped by action. */
  byAction: Record<string, number>;
  /** Event count grouped by user ID. */
  byUser: Record<string, number>;
  /** Event count grouped by status code group. */
  byStatusGroup: Record<string, number>;
  /** Last 10 error events (4xx/5xx). */
  recentErrors: AuditEvent[];
}

// ---------------------------------------------------------------------------
// In-memory circular buffer
// ---------------------------------------------------------------------------

/** Changes kept (sign-ins, writes, deletions, administration), oldest trimmed first. AUDIT_MAX_EVENTS, default 20,000. */
const MAX_EVENTS = Math.max(1000, Number(process.env['AUDIT_MAX_EVENTS'] ?? 20_000) || 20_000);

/**
 * Reads kept (every GET, whatever it reads). They are counted apart from
 * changes: every page someone opens is several reads, and they must never
 * push who-changed-what out of the trail. AUDIT_MAX_READS, default 5,000.
 */
const MAX_READS = Math.max(1000, Number(process.env['AUDIT_MAX_READS'] ?? 5_000) || 5_000);

const SENSITIVE_PARAM = /^(token|access_token|id_token|refresh_token|api[_-]?key|key|secret|password|code|signature|sig|ticket)$/i;

/**
 * A request URL with credentials taken out, as stored and logged: sensitive
 * query values (the event stream's ?ticket=) and path segments that carry a secret
 * (an invite link's /invites/<token>/…).
 */
export function redactRequestUrl(url: string, params?: unknown): string {
  let out = url;
  if (params && typeof params === 'object') {
    for (const [name, value] of Object.entries(params)) {
      if (SENSITIVE_PARAM.test(name) && typeof value === 'string' && value.length >= 8) {
        out = out.split(encodeURIComponent(value)).join('[REDACTED]').split(value).join('[REDACTED]');
      }
    }
  }
  // Before routing (a request log line), a known secret-bearing path is redacted by its shape
  out = out.replace(/(\/invites\/)[^/?#]+(\/(?:validate|accept))/, '$1[REDACTED]$2');
  return redactUrl(out);
}

/** Remove credentials from a request URL before it is stored (e.g. the event stream's ?ticket=). */
export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const params = new URLSearchParams(url.slice(q + 1));
  let changed = false;
  for (const key of [...params.keys()]) {
    if (SENSITIVE_PARAM.test(key)) {
      params.set(key, '[REDACTED]');
      changed = true;
    }
  }
  return changed ? `${url.slice(0, q)}?${params.toString()}` : url;
}

/** Debounce trim — only run trim every N events instead of on every request. */
const TRIM_INTERVAL = 50;
const AUDIT_TABLE = 'audit_events';
const READS_TABLE = 'audit_reads';
const _sinceLastTrim: Record<string, number> = { [AUDIT_TABLE]: 0, [READS_TABLE]: 0 };

// ---------------------------------------------------------------------------
// Action classification
// ---------------------------------------------------------------------------

/**
 * Classify an HTTP request into an audit action category.
 *
 * Classification rules (evaluated in order):
 * 1. Auth URL patterns (`/api/v1/auth/*`) → `'auth'`
 * 2. A change through a route only an admin may use (users, SSO, settings,
 *    webhooks…) → `'admin'`: the access layer's level for the route decides
 * 3. `DELETE` method → `'delete'`
 * 4. `GET` / `HEAD` / `OPTIONS` methods → `'read'`
 * 5. `POST` / `PUT` / `PATCH` → `'write'`
 * 6. Fallback → `'read'`
 *
 * @param method - HTTP method.
 * @param url - Request URL path.
 * @param access - The access level of the route that served it, when known.
 * @returns The classified {@link AuditAction}.
 */
export function classifyAction(method: string, url: string, access?: Access): AuditAction {
  const upperMethod = method.toUpperCase();
  const normalizedUrl = url.split('?')[0] ?? url;
  const reading = upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS';

  // Auth patterns
  if (/\/api\/v1\/auth(\/|$)/i.test(normalizedUrl)) {
    return 'auth';
  }

  // Administration: a change only an admin may make
  if (access === 'admin' && !reading) {
    return 'admin';
  }

  // DELETE is always 'delete'
  if (upperMethod === 'DELETE') {
    return 'delete';
  }

  // Read operations
  if (reading) {
    return 'read';
  }

  // Write operations
  if (upperMethod === 'POST' || upperMethod === 'PUT' || upperMethod === 'PATCH') {
    return 'write';
  }

  return 'read';
}

// ---------------------------------------------------------------------------
// Resource extraction
// ---------------------------------------------------------------------------

/**
 * Known resource type mappings from URL path segments to friendly names.
 */
const RESOURCE_MAP: Record<string, string> = {
  opportunities: 'opportunity',
  findings: 'finding',
  reports: 'report',
  snapshots: 'snapshot',
  gate: 'gate',
  webhooks: 'webhook',
  experiments: 'experiment',
  'api-keys': 'api-key',
  audit: 'audit',
};

/**
 * Extract the resource type and ID from a URL path.
 *
 * Matches patterns like `/api/v1/<resource>/<id>` and resolves
 * the resource segment to a friendly singular name.
 *
 * @param url - Request URL path.
 * @returns An object with optional `resourceType` and `resourceId`.
 */
export function extractResource(url: string): { resourceType?: string; resourceId?: string } {
  const cleanUrl = url.split('?')[0] ?? url;
  const match = cleanUrl.match(/\/api\/v1\/([\w-]+)(?:\/([\w-]+))?/);

  if (!match) {
    return {};
  }

  const segment = match[1]!;
  const id = match[2];

  const resourceType = RESOURCE_MAP[segment] ?? segment;

  return {
    resourceType,
    resourceId: id,
  };
}

// ---------------------------------------------------------------------------
// Audit middleware (Fastify onResponse hook)
// ---------------------------------------------------------------------------

/**
 * Register the audit logging `onResponse` hook on a Fastify instance.
 *
 * For every completed request, captures method, URL, status code,
 * user info (from auth middleware), timing, IP, User-Agent, and
 * classified action. The event is pushed into a circular buffer
 * (capped at {@link MAX_EVENTS}).
 *
 * @param app - Fastify instance to hook into.
 *
 * @example
 * ```ts
 * import { registerAuditMiddleware } from './middleware/audit.js';
 *
 * const app = Fastify();
 * registerAuditMiddleware(app);
 * ```
 */
export function registerAuditMiddleware(app: FastifyInstance): void {
  app.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => {
    // Health probes (a container checks every few seconds) would push real events out of the capped trail
    const path = request.url.split('?')[0];
    if (path === '/health' || path === '/api/v1/health') return;
    const user = (request as FastifyRequest & { user?: AuthUser }).user;

    const url = redactRequestUrl(request.url, request.params);
    const { resourceType, resourceId } = extractResource(url);

    const event: AuditEvent = {
      id: generateId(),
      timestamp: nowISO(),
      method: request.method,
      url,
      statusCode: reply.statusCode,
      action: classifyAction(request.method, request.url, routeAccess.get(`${request.method.toUpperCase()} ${request.routeOptions.url ?? ''}`)),
      duration_ms: Math.round(reply.elapsedTime),
      ip: request.ip ?? 'unknown',
      userAgent: (request.headers['user-agent'] as string) ?? '',
      resourceType,
      resourceId,
    };

    if (user) {
      event.userId = user.id;
      event.username = user.username ?? user.id;
      event.role = user.role;
    }

    // Reads and changes are kept apart, each with its own limit
    const table = isRead(event.method, event.url) ? READS_TABLE : AUDIT_TABLE;
    await store.set(table, event.id, event);

    // Debounce trim: enforce the limit every TRIM_INTERVAL events
    _sinceLastTrim[table] = (_sinceLastTrim[table] ?? 0) + 1;
    if (_sinceLastTrim[table] >= TRIM_INTERVAL) {
      _sinceLastTrim[table] = 0;
      await store.trim(table, table === READS_TABLE ? MAX_READS : MAX_EVENTS);
    }

    logger.debug(
      `Audit: ${event.method} ${event.url} → ${event.statusCode} ` +
      `(${event.duration_ms}ms, action=${event.action}` +
      `${event.userId ? `, user=${event.userId}` : ''})`,
    );
  });
}

// ---------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------

/**
 * Compute the status group string ('2xx', '3xx', '4xx', '5xx') for a
 * given HTTP status code.
 *
 * @param statusCode - HTTP status code.
 * @returns Status group string.
 */
function statusGroup(statusCode: number): string {
  const group = Math.floor(statusCode / 100);
  return `${group}xx`;
}

/** Requests that change nothing although they are not GETs: a ticket for the event stream is asked for by every open page. */
const READ_ONLY_POSTS = new Set(['/api/v1/auth/ws-ticket']);

/** A request that changes nothing. */
function isRead(method: string, url = ''): boolean {
  const m = method.toUpperCase();
  return m === 'GET' || m === 'HEAD' || m === 'OPTIONS' || READ_ONLY_POSTS.has(url.split('?')[0] ?? '');
}

/**
 * Stored events, newest first: changes, reads, or both. Writes and deletions
 * are never reads and plain reads never changes; sign-in and administration
 * events are both (signing in changes, opening the users page reads).
 */
async function loadEvents(action?: AuditAction, kind?: AuditEventFilter['kind']): Promise<AuditEvent[]> {
  const changes = action === 'read' || kind === 'reads' ? [] : await store.recent<AuditEvent>(AUDIT_TABLE, MAX_EVENTS);
  const reads = action === 'write' || action === 'delete' || kind === 'changes' ? [] : await store.recent<AuditEvent>(READS_TABLE, MAX_READS);
  if (reads.length === 0) return changes;
  if (changes.length === 0) return reads;
  return [...changes, ...reads].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/**
 * Retrieve audit events, optionally filtered.
 *
 * Events are returned in reverse chronological order (newest first).
 *
 * @param filters - Optional filter criteria.
 * @returns A filtered and paginated array of {@link AuditEvent} objects,
 *          plus the total count of matching events.
 */
export async function getAuditEvents(filters?: AuditEventFilter): Promise<{
  events: AuditEvent[];
  total: number;
}> {
  // Newest first; a filter on the action reads only the table that holds it
  let events = await loadEvents(filters?.action, filters?.kind);

  if (filters?.action) {
    events = events.filter((e) => e.action === filters.action);
  }

  if (filters?.userId) {
    events = events.filter((e) => e.userId === filters.userId);
  }

  if (filters?.method) {
    events = events.filter((e) => e.method.toUpperCase() === filters.method!.toUpperCase());
  }

  if (filters?.status) {
    events = events.filter((e) => statusGroup(e.statusCode) === filters.status);
  }

  // Moments are compared as moments: a filter written with an offset means the same instant
  if (filters?.from) {
    const from = Date.parse(filters.from);
    events = events.filter((e) => Date.parse(e.timestamp) >= from);
  }

  if (filters?.to) {
    const to = Date.parse(filters.to);
    events = events.filter((e) => Date.parse(e.timestamp) <= to);
  }

  const total = events.length;

  const offset = filters?.offset ?? 0;
  const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 1000);

  events = events.slice(offset, offset + limit);

  return { events, total };
}

/**
 * Compute aggregated audit statistics.
 *
 * @returns An {@link AuditStats} object with totals, breakdowns, and recent errors.
 */
export async function getAuditStats(): Promise<AuditStats> {
  const byAction: Record<string, number> = {};
  const byUser: Record<string, number> = {};
  const byStatusGroup: Record<string, number> = {};
  const errors: AuditEvent[] = [];

  const allEvents = (await loadEvents()).reverse(); // oldest first

  for (const event of allEvents) {
    // By action
    byAction[event.action] = (byAction[event.action] ?? 0) + 1;

    // By user
    const userKey = event.userId ?? 'anonymous';
    byUser[userKey] = (byUser[userKey] ?? 0) + 1;

    // By status group
    const group = statusGroup(event.statusCode);
    byStatusGroup[group] = (byStatusGroup[group] ?? 0) + 1;

    // Collect errors
    if (event.statusCode >= 400) {
      errors.push(event);
    }
  }

  return {
    total: allEvents.length,
    byAction,
    byUser,
    byStatusGroup,
    recentErrors: errors.slice(-10).reverse(),
  };
}

/**
 * Clear all audit events from the buffer.
 *
 * Primarily intended for test cleanup.
 */
export async function clearAuditEvents(): Promise<void> {
  await store.clear(AUDIT_TABLE);
  await store.clear(READS_TABLE);
}

/**
 * Every stored event, changes and reads, in no particular order.
 *
 * @returns The stored events (read-only).
 */
export async function getAuditBuffer(): Promise<readonly AuditEvent[]> {
  return [...(await store.all<AuditEvent>(AUDIT_TABLE)), ...(await store.all<AuditEvent>(READS_TABLE))];
}
