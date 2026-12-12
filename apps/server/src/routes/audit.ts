/**
 * @module @recurrsive/server/routes/audit
 *
 * Enhanced audit trail routes for querying audit log events and statistics.
 *
 * Replaces the original stub with endpoints backed by the audit middleware's
 * in-memory circular buffer. Both routes require authentication with at least
 * `analyst` role.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { authMiddleware } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import {
  AUDIT_ACTIONS,
  AUDIT_KINDS,
  AUDIT_STATUS_GROUPS,
  getAuditEvents,
  getAuditStats,
} from '../middleware/audit.js';
import type {
  AuditAction,
  AuditEventFilter,
} from '../middleware/audit.js';
import * as Q from './query.js';

interface AuditQuery {
  action?: AuditAction;
  kind?: (typeof AUDIT_KINDS)[number];
  userId?: string;
  method?: string;
  status?: (typeof AUDIT_STATUS_GROUPS)[number];
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register enhanced audit trail routes.
 *
 * Routes:
 * - `GET /api/v1/audit` — List audit events with optional filters.
 * - `GET /api/v1/audit/stats` — Aggregated audit statistics.
 *
 * Both routes require `analyst` role or above.
 *
 * @param app - Fastify instance.
 */
export async function registerAuditRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/audit
   *
   * List audit events with optional filters and pagination.
   *
   * Query parameters:
   * - `action` — Filter by action: `read`, `write`, `delete`, `auth`, `admin`.
   * - `kind` — `changes` (requests that changed something) or `reads`.
   * - `userId` — Filter by user ID.
   * - `method` — Filter by HTTP method: `GET`, `POST`, `PUT`, `DELETE`, etc.
   * - `status` — Filter by status group: `2xx`, `3xx`, `4xx`, `5xx`.
   * - `from` — ISO 8601 date-time with its zone, include events at or after this moment.
   * - `to` — ISO 8601 date-time with its zone, include events at or before this moment.
   * - `limit` — Max events to return (default 100, max 1000).
   * - `offset` — Pagination offset (default 0).
   */
  app.get<{ Querystring: AuditQuery }>('/api/v1/audit', {
    preHandler: [authMiddleware, requireRole('analyst')],
    schema: {
      querystring: Q.queryOf({
        action: Q.oneOf(AUDIT_ACTIONS, 'Kind of request'),
        kind: Q.oneOf(AUDIT_KINDS, 'Only the requests that changed something, or only the reads'),
        userId: Q.text('User ID', 100),
        method: Q.oneOf(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], 'HTTP method'),
        status: Q.oneOf(AUDIT_STATUS_GROUPS, 'Group of response status'),
        from: { type: 'string', format: 'date-time', description: 'Events at or after this moment (ISO 8601)' },
        to: { type: 'string', format: 'date-time', description: 'Events at or before this moment (ISO 8601)' },
        ...Q.page(100, 1000),
      }),
    },
  }, async (request, reply) => {
    const { action, kind, userId, method, status, from, to, limit, offset } = request.query;
    const filters: AuditEventFilter = {
      ...(action ? { action } : {}), ...(kind ? { kind } : {}), ...(userId ? { userId } : {}), ...(method ? { method } : {}), ...(status ? { status } : {}),
      ...(from ? { from } : {}), ...(to ? { to } : {}), limit, offset,
    };

    const { events, total } = await getAuditEvents(filters);

    return reply.status(200).send({
      data: events,
      total,
      limit,
      offset,
    });
  });

  /**
   * GET /api/v1/audit/stats
   *
   * Return aggregated audit statistics including totals by action,
   * user, status group, and recent errors.
   */
  app.get('/api/v1/audit/stats', {
    preHandler: [authMiddleware, requireRole('analyst')],
  }, async (_request, reply) => {
    const stats = await getAuditStats();

    return reply.status(200).send({
      data: stats,
    });
  });

  /**
   * GET /api/v1/audit/summary
   *
   * Return summary statistics of audit events.
   * Derived from the same data as /audit/stats but in a simplified shape.
   */
  app.get('/api/v1/audit/summary', {
    preHandler: [authMiddleware, requireRole('analyst')],
  }, async (_request, reply) => {
    const stats = await getAuditStats();

    // Count recent events (last 24 hours)
    const { events: allEvents } = await getAuditEvents({ limit: 1000 });
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recentCount = allEvents.filter(e => e.timestamp >= oneDayAgo).length;

    return reply.status(200).send({
      data: {
        total_events: stats.total,
        by_action: stats.byAction,
        recent_count: recentCount,
      },
    });
  });
}
