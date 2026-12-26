/**
 * @module @recurrsive/server
 *
 * Server factory for the Recurrsive REST + WebSocket API.
 *
 * Creates a configured Fastify instance with CORS, all REST routes,
 * and WebSocket support for real-time analysis streaming.
 *
 * @packageDocumentation
 */

import { logLevel, plural } from '@recurrsive/core';
import { stopAnswers } from './ask/answering.js';
import { stopFixes } from './fixes.js';
import { projects } from './project-states.js';
import { BlockList, isIP } from 'node:net';
import Fastify, { type FastifyInstance } from 'fastify';
import formbody from '@fastify/formbody';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import helmet from '@fastify/helmet';
import { pruneAgents } from './agents/grants.js';
import { allowedOrigins } from './origins.js';
import { registerRoutes } from './routes/index.js';
import type { ServerLog } from './log.js';
import { registerWebSocket } from './ws/index.js';
import { registerRateLimit } from './middleware/rate-limit.js';
import { registerErrorHandler } from './middleware/error-handler.js';
import { redactRequestUrl, registerAuditMiddleware } from './middleware/audit.js';
import { optionalAuth } from './middleware/auth.js';
import { registerAccessControl } from './middleware/access.js';
import { registerRequestContract } from './routes/query.js';
import { scheduleBackups } from './backup.js';
import { assertSecureConfig } from './config/security.js';
import { assertLimits } from './config/limits.js';
import { store } from './store.js';
import { registerEventDispatch, flushEventDispatch } from './deliveries/dispatch.js';
import { pruneLinks } from './middleware/links.js';
import { pruneEndedSessions } from './middleware/sessions.js';
import { allowJobs, stopJobs } from './worker-job.js';
import { settleBackground } from './background.js';
import { STOPPED } from './boot-recovery.js';
import { holdLease } from './instance.js';
import { keepProjectsCurrent } from './staying-current.js';

/** An answer shorter than this is sent as it is: compressing it saves nothing. */
const COMPRESS_FROM_BYTES = 1024;

/** How often ended sessions are pruned while the server runs. */
export const SESSION_PRUNE_INTERVAL_MS = 3_600_000;

/**
 * How long a closing server waits for its background work to record how it
 * ended: within the 10 s a container is given to stop (Docker's default)
 * before it is killed, with room for the stores to close after.
 */
export const CLOSE_WAIT_MS = 5_000;

// ---------------------------------------------------------------------------
// Server options
// ---------------------------------------------------------------------------

/** Configuration options for the Recurrsive API server. */
export interface ServerOptions {
  /** Port to listen on (default: 3000). */
  port?: number;
  /** Host to bind to (default: '0.0.0.0'). */
  host?: string;
  /** Request logging: on by default to standard output, off with `false`, or to the log the caller opened (and will end: ./log.ts). */
  logger?: boolean | ServerLog;
  /** Max requests per minute per client (default: 100). Set 0 to disable. */
  rateLimitMax?: number;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create and configure a Fastify server instance.
 *
 * Registers all middleware, route handlers, and the WebSocket plugin.
 * The returned instance is ready to be started with `.listen()`.
 *
 * @param options - Server configuration options.
 * @returns A fully configured but not-yet-listening Fastify instance.
 *
 * @example
 * ```ts
 * import { createServer } from '@recurrsive/server';
 *
 * const app = await createServer({ port: 3000 });
 * await app.listen({ port: 3000, host: '0.0.0.0' });
 * ```
 */
/** Loopback, link-local and private (RFC 1918, unique-local) networks: where a reverse proxy in front of the server lives. */
const PRIVATE_NETWORKS = (() => {
  const list = new BlockList();
  for (const [net, prefix] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) list.addSubnet(net, prefix, 'ipv4');
  for (const [net, prefix] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) list.addSubnet(net, prefix, 'ipv6');
  return list;
})();

/** Whether an address (IPv4, IPv6 or IPv4-mapped IPv6) is on a loopback, link-local or private network. */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped ? mapped[1]! : address;
  const family = isIP(ip);
  return family !== 0 && PRIVATE_NETWORKS.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * `TRUST_PROXY`: unset/false → trust no proxy; an integer N → trust up to N
 * proxy hops, each only if it is on a private network (a hop count alone would
 * let a client that reaches the server directly forge X-Forwarded-For, which
 * is why Fastify ≥ 5.12 refuses a bare number); otherwise a comma-separated
 * list of proxy addresses or CIDRs.
 */
export function parseTrustProxy(value: string | undefined): false | string[] | ((address: string, hop: number) => boolean) {
  if (!value || value === 'false' || value === '0') return false;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return (address: string, hop: number) => hop < hops && isPrivateAddress(address);
  }
  if (value === 'true') {
    throw new Error('TRUST_PROXY=true would let any client spoof its IP; set the number of proxy hops (e.g. 1) or the proxy addresses');
  }
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

/** A whole number of requests from the environment, or the default when it is unset or not one. */
function limitFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

export async function createServer(options?: ServerOptions): Promise<FastifyInstance> {
  // Refuse to start in production with default or weak secrets, and anywhere with a limit that is not a number
  assertSecureConfig();
  assertLimits();
  // Work starts: a server closed earlier in this process had stopped it
  projects.startTaking();
  allowJobs();
  // This process's lease: work it records is closed by another process only once the lease lapses
  const releaseLease = holdLease();

  const app = Fastify({
    logger: options?.logger === false ? false : {
      level: logLevel(),
      ...(typeof options?.logger === 'object' ? { stream: options.logger } : {}),
      serializers: {
        // Credentials never reach the logs: the event stream's ?ticket=
        req: (req: { method?: string; url?: string; hostname?: string; ip?: string }) => ({
          method: req.method, url: redactRequestUrl(req.url ?? ''), hostname: req.hostname, remoteAddress: req.ip,
        }),
      },
    },
    // Which X-Forwarded-* hops to believe. Unset: none (direct exposure).
    // Behind one reverse proxy (EasyPanel/Traefik, nginx): TRUST_PROXY=1.
    trustProxy: parseTrustProxy(process.env['TRUST_PROXY']),
    // Reject unknown body fields where a schema says additionalProperties:false
    // (Fastify's default silently strips them, so typos "succeed" doing nothing).
    ajv: { customOptions: { removeAdditional: false } },
    // An entity is named by its path as well as by its id, and a path is longer than the router's 100 letters
    routerOptions: { maxParamLength: 1000 },
  });

  // Initialize the store backend (creates PostgreSQL tables if needed)
  await store.initialize();

  // SAML IdPs POST application/x-www-form-urlencoded to the ACS endpoint
  await app.register(formbody);

  // Register global error handler
  registerErrorHandler(app);

  await app.register(cors, { origin: allowedOrigins() });

  // Register security headers (X-Frame-Options, CSP, etc.)
  // JSON API: nothing should ever be rendered or framed. Routes that serve
  // HTML (the API docs page) set their own, narrower policy.
  await app.register(helmet, {
    // Over https, come back over https for a year: for this host alone (other hosts of the domain are not
    // this product's to decide), as the dashboard and the website say it
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
  });

  // Smaller on the way wherever the server stands: nothing has to be put in front of it for that
  await app.register(compress, { threshold: COMPRESS_FROM_BYTES });

  // What the server answers is of one account and of the moment, so nothing on the way keeps it unless a route says
  // so. A page arrives as it was written: a CDN that writes a script of its own into pages leaves this one alone
  app.addHook('onSend', async (_request, reply) => {
    if (reply.hasHeader('cache-control')) return;
    reply.header('Cache-Control', String(reply.getHeader('content-type')).startsWith('text/html') ? 'no-store, no-transform' : 'no-store');
  });

  // An empty body sent with Content-Type: application/json (common in HTTP
  // clients for bodiless POST/DELETE) means "no body", not a 400. Everything
  // else goes through Fastify's own parser (prototype-poisoning protection).
  const defaultJsonParser = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim() === '') {
      done(null, undefined);
      return;
    }
    defaultJsonParser(request, text, done);
  });

  // Register rate limiting (skip if explicitly disabled)
  // Who is asking (populates request.user if valid credentials are present, never rejects). Runs in onRequest so
  // the access check below precedes body parsing and validation: unauthenticated callers get 401, never a 400
  // leaking schema. It comes before the rate limit, which counts a signed-in request by its account.
  app.addHook('onRequest', optionalAuth);

  const rateLimitMax = options?.rateLimitMax ?? limitFromEnv('RATE_LIMIT_MAX', 100);
  if (rateLimitMax > 0) {
    await registerRateLimit(app, { max: rateLimitMax, userMax: limitFromEnv('RATE_LIMIT_USER_MAX', rateLimitMax * 6) || rateLimitMax * 6 });
  }

  // Register audit logging (before routes, to capture all requests)
  registerAuditMiddleware(app);

  // `?project=<id or slug>` selects the project an analysis-scoped route reads.
  // It is taken out of the query here, so route schemas never see it.
  app.decorateRequest('projectSelector', undefined);
  app.addHook('onRequest', async (request) => {
    const query = request.query as Record<string, unknown> | undefined;
    const selector = query?.['project'];
    if (query && selector !== undefined) {
      delete query['project'];
      if (typeof selector === 'string' && selector.length > 0) request.projectSelector = selector;
    }
  });

  // Closed by default: every route registered below takes the query parameters and the fields it declares, and no others
  registerRequestContract(app);

  // Deny by default: attach an access check to every route registered below
  registerAccessControl(app);

  // Register all REST routes
  await registerRoutes(app);

  // Register WebSocket handler
  await registerWebSocket(app);

  // Outbound events: webhooks and tracked issues, for analyses, outcomes and decisions
  const stopEventDispatch = registerEventDispatch();

  // Sessions that ended more than a day ago, links that ran out a month ago and agents nobody uses are pruned every hour (and at boot, by recoverAfterRestart)
  const pruning = setInterval(() => {
    Promise.all([pruneEndedSessions(), pruneLinks(), pruneAgents()]).catch((err: unknown) => app.log.warn(`Could not prune ended sessions and links: ${err instanceof Error ? err.message : String(err)}`));
  }, SESSION_PRUNE_INTERVAL_MS);
  pruning.unref();

  // A backup every day by default, the newest seven kept (BACKUP_EVERY_HOURS, BACKUP_KEEP); never in tests
  const stopBackups = process.env['NODE_ENV'] === 'test' ? () => undefined : scheduleBackups();

  // Projects stay current by themselves, where nobody turned that off; never in tests
  const stopLooking = process.env['NODE_ENV'] === 'test' ? () => undefined : keepProjectsCurrent();

  // Closing: nothing new starts, what runs on a worker is stopped, and what was running records how it ended
  // while the stores are still open; what has not ended in time is closed as interrupted at the next boot
  app.addHook('preClose', async () => {
    stopLooking();
    stopFixes(`${STOPPED} Ask for it again.`);
    await Promise.all([projects.stopTaking(), stopAnswers()]);
    await stopJobs(STOPPED);
    const left = await settleBackground(CLOSE_WAIT_MS);
    if (left > 0) app.log.warn(`${plural(left, 'piece of background work was', 'pieces of background work were')} still running at close; the next boot closes what they left as interrupted`);
  });

  // Then the stores close, the lease given up first: what this process left open is another's to close now
  app.addHook('onClose', async () => {
    await releaseLease();
    stopBackups();
    clearInterval(pruning);
    stopEventDispatch();
    await flushEventDispatch();
    await projects.closeAll();
    await store.close();
  });

  return app;
}

// Re-export types for consumers
export type { ServerOptions as RecurrsiveServerOptions };
export { projects } from './project-states.js';
export type {
  AnalysisPhase,
  AnalysisStatus,
  AnalysisHistoryEntry,
  SuccessfulRun,
  FailedRun,
  AnalysisCache,
} from './state.js';
export type { WSEventType, WSEvent, WSBroadcast } from './events/bus.js';
