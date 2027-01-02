/**
 * @module server/middleware/access
 *
 * Deny-by-default authorization. Every route registered on the server gets
 * an access check attached at registration time (Fastify `onRoute`, run as
 * the route's first `onRequest` hook), so a
 * route that forgets `authMiddleware` / `requireRole` is still protected.
 *
 * Policy, in order:
 * 1. An explicit `config: { access }` on the route wins.
 * 2. Routes in {@link PUBLIC_ROUTES} are public.
 * 3. Routes under an {@link ADMIN_PREFIXES} entry require `admin`.
 * 4. Mutations under an {@link ADMIN_WRITE_PREFIXES} entry require `admin`.
 * 5. `/api/v1/auth/*` requires any authenticated user.
 * 6. Otherwise: safe methods (GET/HEAD/OPTIONS) require `viewer`,
 *    everything else requires `analyst`.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions, onRequestHookHandler } from 'fastify';
import { hasMinRole, type Role } from './rbac.js';
import type { AuthUser } from './auth.js';

export type Access = 'public' | Role;

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Overrides the default access policy for this route. */
    access?: Access;
    /** A request that changes nothing though its method could: a question, which has a body because it is long. */
    changes?: false;
  }
}

/** Method + path pairs reachable without credentials. Paths are Fastify route patterns. */
export const PUBLIC_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['GET', '/health'],
  ['GET', '/api/v1/setup/status'],
  ['POST', '/api/v1/setup'], // handler refuses once an admin exists
  ['POST', '/api/v1/auth/login'],
  ['POST', '/api/v1/links/open'], // whoever holds a link is who it was handed to
  ['POST', '/api/v1/links/use'],
  ['GET', '/api/v1/sso/login/:provider'],
  ['GET', '/api/v1/sso/metadata/:provider'],
  ['GET', '/api/v1/sso/public'], // what a login page offers: provider ids and names
  ['POST', '/api/v1/sso/callback/:provider'], // authenticated by the verified SAML signature
  ['POST', '/api/v1/sso/exchange'], // authenticated by the one-time code the callback issued
  ['GET', '/api/v1/openapi.json'],
  ['GET', '/api/docs'],
  ['GET', '/ws'], // the event stream: opened with a one-time ticket, which the handler redeems
  ['POST', '/api/v1/hooks/push'], // proven by the configured secret, in the way of each git host
  ['POST', '/api/v1/hooks/github'], // the same
  // An agent asks to be let in: nothing is given before a person, signed in, has said yes
  ['GET', '/.well-known/oauth-protected-resource/mcp'],
  ['GET', '/.well-known/oauth-authorization-server'],
  ['POST', '/oauth/register'], // keeps nothing: what is registered is the id itself, signed
  ['POST', '/oauth/token'], // against a code or a pass that was given, and the proof that goes with it
  ['POST', '/oauth/revoke'], // whoever holds a pass can give it back
  // The command line that matches this server: the open-source program, the same for everyone
  ['GET', '/install.sh'],
  ['GET', '/install.ps1'],
  ['GET', '/install/:file'],
];

/** Every method under these prefixes requires admin. */
export const ADMIN_PREFIXES: readonly string[] = [
  '/api/v1/users',
  // A backup holds every account, session and stored credential (encrypted): taking and listing them is an admin's
  '/api/v1/backups',
  '/api/v1/invites',
  '/api/v1/api-keys',
  '/api/v1/sso',
  '/api/v1/git-credentials',
  '/api/v1/model',
  // A token that acts on the team's issue tracker, and which projects it acts for
  '/api/v1/connections',
  '/api/v1/push-hook',
  '/api/v1/audit',
  // A webhook's address often carries a token (Slack, Teams, Zapier): reading registrations is an admin's too
  '/api/v1/webhooks',
];

/** Mutations under these prefixes require admin (reads require viewer). */
export const ADMIN_WRITE_PREFIXES: readonly string[] = [
  '/api/v1/config',
  '/api/v1/rules',
  '/api/v1/production/source',
];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function underPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function isPublic(method: string, path: string): boolean {
  const m = method === 'HEAD' ? 'GET' : method;
  return PUBLIC_ROUTES.some(([pm, pp]) => pm === m && pp === path);
}

/** Resolve the access level for a route (method + Fastify path pattern). */
export function resolveAccess(method: string, path: string, override?: Access): Access {
  if (override) return override;
  const m = method.toUpperCase();
  if (isPublic(m, path)) return 'public';
  if (ADMIN_PREFIXES.some((p) => underPrefix(path, p))) return 'admin';
  if (!SAFE_METHODS.has(m) && ADMIN_WRITE_PREFIXES.some((p) => underPrefix(path, p))) return 'admin';
  if (underPrefix(path, '/api/v1/auth')) return 'viewer';
  return SAFE_METHODS.has(m) ? 'viewer' : 'analyst';
}

function enforce(access: Exclude<Access, 'public'>): onRequestHookHandler {
  return async function accessCheck(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as FastifyRequest & { user?: AuthUser }).user;
    if (!user) {
      return reply.code(401).send({
        error: 'Unauthorized',
        message: 'Valid authentication required — use Authorization: Bearer <token> or X-API-Key header',
      });
    }
    if (!hasMinRole(user.role, access)) {
      return reply.code(403).send({
        error: 'Forbidden',
        message: `This action requires the ${access} role`,
      });
    }
  };
}

/** Access level resolved for each registered route, for auditing and tests. */
export const routeAccess = new Map<string, Access>();

/** Every registered route with its access level and schema (source of the OpenAPI document). */
export interface CatalogRoute {
  method: string;
  url: string;
  access: Access;
  schema?: RouteOptions['schema'];
}
export const routeCatalog: CatalogRoute[] = [];

/**
 * Install the access layer. Must be called before any route is registered,
 * after an app-level onRequest hook that populates `request.user`
 * (`optionalAuth`); app-level hooks run before route-level ones.
 */
export function registerAccessControl(app: FastifyInstance): void {
  app.addHook('onRoute', (route: RouteOptions) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const override = route.config?.access;
    const levels = new Set(methods.map((m) => resolveAccess(m, route.url, override)));
    // A route object serving several methods gets the strictest level among them.
    const order: Access[] = ['admin', 'analyst', 'viewer', 'public'];
    const access = order.find((a) => levels.has(a)) ?? 'admin';
    for (const m of methods) {
      routeAccess.set(`${m.toUpperCase()} ${route.url}`, access);
      if (m.toUpperCase() !== 'HEAD') routeCatalog.push({ method: m.toUpperCase(), url: route.url, access, ...(route.schema ? { schema: route.schema } : {}) });
    }
    if (access === 'public') return;

    // onRequest: runs before body parsing and schema validation.
    const existing = route.onRequest;
    const check = enforce(access);
    route.onRequest = existing
      ? [check, ...(Array.isArray(existing) ? existing : [existing])]
      : [check];
  });
}
