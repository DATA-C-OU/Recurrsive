/**
 * @module @recurrsive/server/middleware/rbac
 *
 * Role-based access control (RBAC) middleware for the Recurrsive API server.
 *
 * Defines a three-tier role hierarchy (`admin > analyst > viewer`) and
 * provides a Fastify preHandler hook factory that gates route access
 * based on a minimum required role.
 *
 * @packageDocumentation
 */

import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';

// ---------------------------------------------------------------------------
// Role definitions
// ---------------------------------------------------------------------------

/** Supported RBAC roles, ordered from most to least privileged. */
export type Role = 'admin' | 'analyst' | 'viewer';

/**
 * Numeric privilege level per role.
 * Higher numbers mean more permissions.
 */
const ROLE_LEVELS: Record<Role, number> = {
  admin: 3,
  analyst: 2,
  viewer: 1,
} as const;

// ---------------------------------------------------------------------------
// Role check helpers
// ---------------------------------------------------------------------------

/**
 * Check whether a role string is a valid {@link Role}.
 *
 * @param role - Value to test.
 * @returns `true` if `role` is `'admin'`, `'analyst'`, or `'viewer'`.
 */
export function isValidRole(role: string): role is Role {
  return role === 'admin' || role === 'analyst' || role === 'viewer';
}

/**
 * Check whether `userRole` has at least the privilege level of `minRole`.
 *
 * @param userRole - The authenticated user's role.
 * @param minRole - The minimum role required for access.
 * @returns `true` if the user's role level ≥ the required level.
 */
export function hasMinRole(userRole: Role, minRole: Role): boolean {
  return ROLE_LEVELS[userRole] >= ROLE_LEVELS[minRole];
}

// ---------------------------------------------------------------------------
// Fastify preHandler hook
// ---------------------------------------------------------------------------

/**
 * Create a Fastify preHandler hook that enforces a minimum role.
 *
 * The hook expects `request.user` to be populated (by the auth middleware)
 * with an object that has a `role` property. If the user's role does
 * not meet the minimum, a 403 Forbidden response is sent.
 *
 * @param minRole - Minimum role required to access the route.
 * @returns A Fastify preHandler hook function.
 *
 * @example
 * ```ts
 * app.post('/api/v1/admin/action', {
 *   preHandler: [authMiddleware, requireRole('admin')],
 * }, handler);
 * ```
 */
export function requireRole(minRole: Role): preHandlerHookHandler {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const user = (request as FastifyRequest & { user?: { role?: string } }).user;

    if (!user) {
      reply.code(401).send({
        error: 'Unauthorized',
        message: 'Authentication required',
      });
      return;
    }

    const userRole = user.role;

    if (!userRole || !isValidRole(userRole)) {
      reply.code(403).send({
        error: 'Forbidden',
        message: 'Invalid or missing role',
      });
      return;
    }

    if (!hasMinRole(userRole, minRole)) {
      reply.code(403).send({
        error: 'Forbidden',
        message: `Requires '${minRole}' role or higher (you have '${userRole}')`,
      });
      return;
    }
  };
}
