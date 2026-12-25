/**
 * @module @recurrsive/server/routes/sso
 *
 * SAML 2.0 single sign-on, service-provider initiated.
 *
 * How someone signs in: the dashboard's login page lists the providers
 * (`GET /api/v1/sso/public`) and starts one (`GET /api/v1/sso/login/:provider`
 * gives the identity provider's address, with the request the answer must
 * match). The identity provider posts the signed assertion to
 * `POST /api/v1/sso/callback/:provider`, which verifies it, finds or
 * provisions the account, and sends the browser to the dashboard with a
 * one-time code. The dashboard's server exchanges the code
 * (`POST /api/v1/sso/exchange`) for the session and keeps it in its HttpOnly
 * cookie, as it does for a password sign-in. A failure sends the browser to
 * the login page with the reason.
 *
 * @packageDocumentation
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { nowISO, inTextOrder } from '@recurrsive/core';
import { issueSessionToken, authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { AccountConflictError, accountMayAct, findOrCreateSSOUser, findUserById, listUsers } from '../middleware/users.js';
import type { PublicUser } from '../middleware/users.js';
import { revokeSession, revokeSessions, type Session } from '../middleware/sessions.js';
import { generateServiceProviderMetadata } from '@node-saml/node-saml';
import {
  acsUrl,
  buildLoginUrl,
  dashboardBaseUrl,
  verifySAMLResponse,
  spEntityId,
  SSOAssertionError,
  SSOConfigurationError,
} from '../sso/saml.js';
import type { SSOConfig, SAMLAssertion } from '../sso/saml.js';

export type { SSOConfig, SAMLAssertion } from '../sso/saml.js';

// ---------------------------------------------------------------------------
// One-time codes: how a verified assertion becomes the dashboard's session
// ---------------------------------------------------------------------------

/** A sign-in that an assertion established and the dashboard has not collected yet. Kept under the hash of its code. */
interface PendingSignIn {
  userId: string;
  username: string;
  provider: string;
  /** Hash of the state the starting browser holds: the sign-in is collected only with it. */
  stateHash: string;
  expiresAt: string;
}

const CODES_TABLE = 'sso_codes';

/** How long the dashboard has to collect a sign-in: the time of two redirects. */
export const SSO_CODE_TTL_MS = 60_000;

const hashCode = (code: string): string => createHash('sha256').update(code).digest('hex');

/** Why a sign-in through SSO did not complete, as the login page is told (`/login?sso_error=<reason>`). */
export type SsoFailure = 'rejected' | 'no_email' | 'no_account' | 'disabled' | 'conflict' | 'unavailable';

/** What the identity provider gets back as RelayState: the dashboard's own token for the browser that started. */
const RELAY_STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** A provider's id: part of the addresses entered at the identity provider. */
const PROVIDER_ID = '^[a-z0-9][a-z0-9-]{0,62}$';

/** A provider as its settings page reads it. */
interface SSOProvider extends SSOConfig {
  /** What to enter at the identity provider; null without PUBLIC_URL (SSO cannot run then). */
  serviceProvider: ReturnType<typeof serviceProviderAddresses>;
}

const withAddresses = (config: SSOConfig): SSOProvider => ({ ...config, serviceProvider: serviceProviderAddresses(config.provider) });

/** The addresses an admin enters at the identity provider; null without PUBLIC_URL (SSO cannot run then). */
function serviceProviderAddresses(provider: string): { acsUrl: string; entityId: string; metadataUrl: string } | null {
  try {
    return { acsUrl: acsUrl(provider), entityId: spEntityId(provider), metadataUrl: spEntityId(provider) };
  } catch {
    return null;
  }
}

/** Why SSO cannot run on this server as configured, or null. */
function configurationProblem(): string | null {
  try {
    acsUrl('x');
    dashboardBaseUrl();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export async function registerSSORoutes(app: FastifyInstance): Promise<void> {
  // The providers a login page offers: their id and name, nothing else (public)
  app.get('/api/v1/sso/public', async (_request, reply) => {
    if (configurationProblem()) return reply.send({ data: [], total: 0 });
    const providers = (await store.all<SSOConfig>('sso_configs'))
      .map((c) => ({ id: c.provider, displayName: c.displayName }))
      .sort((a, b) => inTextOrder(a.displayName, b.displayName));
    return reply.send({ data: providers, total: providers.length });
  });

  // List SSO configurations (admin). Each is stored under its provider id.
  app.get('/api/v1/sso/providers', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const providers = (await store.all<SSOConfig>('sso_configs')).map((config) => ({
      id: config.provider,
      provider: config.provider,
      displayName: config.displayName,
      entityId: config.entityId,
      ssoUrl: config.ssoUrl,
      autoProvision: config.autoProvision,
      defaultRole: config.defaultRole,
      groupRoleMapping: config.groupRoleMapping ?? {},
      createdAt: config.createdAt,
      // What to enter at the identity provider
      serviceProvider: serviceProviderAddresses(config.provider),
    }));

    return reply.send({ data: providers, total: providers.length, problem: configurationProblem() });
  });

  // What an admin enters at the identity provider for a provider id, before the provider is saved: the
  // identity provider is set up with these first, and gives back what the form asks for (admin)
  app.get<{ Params: { id: string } }>('/api/v1/sso/service-provider/:id', {
    preHandler: [authMiddleware],
    schema: { params: { type: 'object', properties: { id: { type: 'string', pattern: PROVIDER_ID } }, required: ['id'] } },
  }, async (request, reply) => {
    return reply.send({ data: serviceProviderAddresses(request.params.id), problem: configurationProblem() });
  });

  // Get SSO config details
  app.get<{ Params: { id: string } }>('/api/v1/sso/providers/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.id);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not found' });
    return reply.send({ data: withAddresses(config) });
  });

  // Create/Update SSO config
  app.put<{ Params: { id: string } }>('/api/v1/sso/providers/:id', {
    preHandler: [authMiddleware],
    schema: {
      params: { type: 'object', properties: { id: { type: 'string', pattern: PROVIDER_ID } } },
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          displayName: { type: 'string', minLength: 1, maxLength: 100, description: 'What its button on the sign-in page says' },
          entityId: { type: 'string', maxLength: 2048, description: 'The identity provider’s entity ID' },
          ssoUrl: { type: 'string', maxLength: 2048, description: 'Where it signs people in' },
          certificate: { type: 'string', maxLength: 20000, description: 'The certificate its answers are signed with' },
          autoProvision: { type: 'boolean', description: 'Whether signing in creates an account' },
          defaultRole: { type: 'string', enum: ['admin', 'analyst', 'viewer'], description: 'For an account none of whose groups gives a role' },
          attributeMapping: {
            type: 'object', additionalProperties: false,
            properties: Object.fromEntries(['userId', 'email', 'firstName', 'lastName', 'role', 'groups'].map((k) => [k, { type: 'string', maxLength: 300 }])),
            description: 'The attribute that holds each: the usual names are tried when not given',
          },
          groupRoleMapping: { type: 'object', maxProperties: 200, additionalProperties: { type: 'string', enum: ['admin', 'analyst', 'viewer'] }, description: 'The role each group gives, by its name' },
        },
      },
    },
  }, async (request, reply) => {
    const body = request.body as Partial<SSOConfig>;
    const existing = await store.get<SSOConfig>('sso_configs', request.params.id);
    const now = nowISO();

    const config: SSOConfig = {
      // The store key is the provider id used in login/callback/metadata URLs.
      provider: request.params.id,
      displayName: body.displayName ?? existing?.displayName ?? request.params.id,
      entityId: body.entityId ?? existing?.entityId ?? '',
      ssoUrl: body.ssoUrl ?? existing?.ssoUrl ?? '',
      certificate: body.certificate ?? existing?.certificate ?? '',
      // Empty: the names identity providers use by default are tried (sso/saml.ts, WELL_KNOWN)
      attributeMapping: { ...(existing?.attributeMapping ?? { userId: '', email: '', firstName: '', lastName: '', role: '', groups: '' }), ...(body.attributeMapping ?? {}) },
      autoProvision: body.autoProvision ?? existing?.autoProvision ?? true,
      defaultRole: body.defaultRole ?? existing?.defaultRole ?? 'viewer',
      groupRoleMapping: body.groupRoleMapping ?? existing?.groupRoleMapping ?? {},
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const missing = (['entityId', 'ssoUrl', 'certificate'] as const).filter((k) => !config[k].trim());
    if (missing.length > 0) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: `SAML provider requires: ${missing.join(', ')}`,
      });
    }
    try {
      const url = new URL(config.ssoUrl);
      if (url.protocol !== 'https:' && process.env['NODE_ENV'] === 'production') throw new Error('https required');
    } catch {
      return reply.status(400).send({ error: 'Bad Request', message: 'ssoUrl must be a valid https URL' });
    }

    await store.set<SSOConfig>('sso_configs', request.params.id, config);
    return reply.status(existing ? 200 : 201).send({ data: withAddresses(config) });
  });

  // Delete SSO config
  app.delete<{ Params: { id: string } }>('/api/v1/sso/providers/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    if (!await store.has('sso_configs', request.params.id)) {
      return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not found' });
    }
    // Nobody is left to administer the server if every active admin signs in through this provider
    const users = await listUsers();
    const admins = users.filter((u) => u.role === 'admin' && u.status === 'active');
    if (admins.length > 0 && admins.every((u) => u.authMethod === 'sso' && u.ssoProvider === request.params.id)) {
      return reply.status(409).send({
        error: 'Conflict',
        message: 'Every active admin signs in through this provider. Create an admin who signs in with a password first.',
        code: 'LAST_ADMIN',
      });
    }
    await store.delete('sso_configs', request.params.id);
    // Its sessions end with it: nobody stays signed in through a provider that is gone
    const signedInThroughIt = new Set(users.filter((u) => u.authMethod === 'sso' && u.ssoProvider === request.params.id).map((u) => u.id));
    await revokeSessions((s) => signedInThroughIt.has(s.userId));
    return reply.status(204).send();
  });

  // Start a sign-in: where to send the browser (the identity provider, with the request its answer must match).
  // `state` is the starting browser's own secret (the dashboard keeps it in an HttpOnly cookie). It comes back
  // with the assertion as RelayState, and the sign-in is collected only by whoever holds it.
  app.get<{ Params: { provider: string }; Querystring: { state: string } }>('/api/v1/sso/login/:provider', {
    schema: { querystring: { type: 'object', required: ['state'], properties: { state: { type: 'string', pattern: RELAY_STATE.source, description: 'A random value the caller keeps, given back with the answer' } } } },
  }, async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.provider);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not configured' });

    let redirectUrl: string;
    try {
      dashboardBaseUrl(); // a sign-in that could not come back is not started
      redirectUrl = await buildLoginUrl(config, request.query.state);
    } catch (err) {
      if (err instanceof SSOConfigurationError) {
        return reply.status(503).send({ error: 'Service Unavailable', message: err.message });
      }
      throw err;
    }

    return reply.send({
      redirectUrl,
      provider: config.provider,
      entityId: spEntityId(config.provider),
      acsUrl: acsUrl(config.provider),
    });
  });

  // Service-provider metadata for configuring the IdP
  app.get<{ Params: { provider: string } }>('/api/v1/sso/metadata/:provider', async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.provider);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not configured' });
    try {
      const xml = generateServiceProviderMetadata({
        issuer: spEntityId(config.provider),
        callbackUrl: acsUrl(config.provider),
        wantAssertionsSigned: true,
      });
      return reply.type('application/samlmetadata+xml').send(xml);
    } catch (err) {
      if (err instanceof SSOConfigurationError) {
        return reply.status(503).send({ error: 'Service Unavailable', message: err.message });
      }
      throw err;
    }
  });

  // The assertion consumer: the identity provider's signed answer, posted by the person's browser.
  // Whatever happens, the browser goes back to the dashboard: signed in, or to the login page with the reason.
  app.post<{ Params: { provider: string } }>('/api/v1/sso/callback/:provider', {
    schema: {
      body: {
        type: 'object',
        required: ['SAMLResponse'],
        properties: {
          SAMLResponse: { type: 'string', minLength: 1, maxLength: 400_000 },
          RelayState: { type: 'string', maxLength: 500 },
        },
      },
    },
  }, async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.provider);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not configured' });

    let dashboard: string;
    try {
      dashboard = dashboardBaseUrl();
    } catch (err) {
      if (err instanceof SSOConfigurationError) return reply.status(503).send({ error: 'Service Unavailable', message: err.message });
      throw err;
    }
    const fail = (reason: SsoFailure, detail: string): FastifyReply => {
      request.log.warn({ provider: request.params.provider, reason, detail }, 'SSO sign-in did not complete');
      return reply.redirect(`${dashboard}/login?sso_error=${reason}&sso_provider=${encodeURIComponent(config.displayName)}`, 303);
    };

    const body = request.body as { SAMLResponse: string; RelayState?: string };
    // Every sign-in is started with a state; an answer without it was not started here
    const state = body.RelayState && RELAY_STATE.test(body.RelayState) ? body.RelayState : null;
    if (!state) return fail('rejected', 'no RelayState: the sign-in was not started from the dashboard');

    // Verify signature, audience, issuer, timing, replay and InResponseTo
    let assertion: SAMLAssertion;
    try {
      assertion = await verifySAMLResponse(config, body.SAMLResponse);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      if (err instanceof SSOConfigurationError) return fail('unavailable', detail);
      if (err instanceof SSOAssertionError) return fail('no_email', detail);
      return fail('rejected', detail);
    }

    // Only an active Recurrsive account signs in: never one disabled here, never an identity with no account,
    // never over an account that signs in another way
    let ssoUser: PublicUser | null;
    try {
      ssoUser = await findOrCreateSSOUser(request.params.provider, assertion.email, assertion.firstName, assertion.lastName, assertion.role, config.autoProvision !== false, assertion.roleFromGroups);
    } catch (err) {
      if (err instanceof AccountConflictError) return fail('conflict', err.message);
      throw err;
    }
    if (!ssoUser) return fail('no_account', `no account for ${assertion.email} and automatic provisioning is off`);
    if (!accountMayAct(ssoUser)) return fail('disabled', `${ssoUser.username} is ${ssoUser.status}`);

    // The session starts when the dashboard collects it, from the browser's own address; until then only this
    // record exists, under the hash of a code that works once and for a minute
    const code = randomBytes(32).toString('hex');
    const now = Date.now();
    // Codes nobody collected are worth nothing after a minute; they are removed as new ones are made
    for (const [key, old] of await store.entries<PendingSignIn>(CODES_TABLE)) {
      if (Date.parse(old.expiresAt) <= now) await store.delete(CODES_TABLE, key);
    }
    await store.set<PendingSignIn>(CODES_TABLE, hashCode(code), {
      userId: ssoUser.id, username: ssoUser.username, provider: request.params.provider, stateHash: hashCode(state),
      expiresAt: new Date(now + SSO_CODE_TTL_MS).toISOString(),
    });
    return reply.redirect(`${dashboard}/api/auth/sso/complete?code=${code}&state=${state}`, 303);
  });

  // The dashboard's server collects a sign-in: the code works once, within a minute of the assertion, and only
  // together with the state the starting browser holds (a code seen in an address or a log is not enough)
  app.post<{ Body: { code: string; state: string } }>('/api/v1/sso/exchange', {
    schema: {
      body: {
        type: 'object', required: ['code', 'state'], additionalProperties: false,
        properties: { code: { type: 'string', pattern: '^[0-9a-f]{64}$' }, state: { type: 'string', pattern: RELAY_STATE.source } },
      },
    },
  }, async (request, reply) => {
    const key = hashCode(request.body.code);
    const pending = await store.get<PendingSignIn>(CODES_TABLE, key);
    const holdsState = pending !== null && pending !== undefined
      && timingSafeEqual(Buffer.from(pending.stateHash, 'hex'), Buffer.from(hashCode(request.body.state), 'hex'));
    // Deleting is the claim: of two requests with one code, one deletes it and the other finds nothing.
    // A wrong state spends the code too: whoever has the code without the state gets one try, not many.
    const claimed = pending ? await store.delete(CODES_TABLE, key) : false;
    if (!pending || !claimed || !holdsState || Date.parse(pending.expiresAt) <= Date.now()) {
      return reply.status(401).send({ error: 'Unauthorized', message: 'This sign-in link has expired or was already used. Start again from the login page.', code: 'SSO_CODE_INVALID' });
    }
    const user = await findUserById(pending.userId);
    if (!user || !accountMayAct(user)) {
      return reply.status(403).send({ error: 'Forbidden', message: user?.status === 'pending' ? 'This account is not active yet in Recurrsive; ask an admin.' : 'This account is disabled in Recurrsive.' });
    }
    // A server-side session like any sign-in (revocable, listed, ended on logout); the token is never stored
    // As the account is now: its role is read here, not carried through the browser
    const { token } = await issueSessionToken({ id: user.id, role: user.role, username: user.username }, request, 'sso', pending.provider);
    return reply.send({
      data: {
        token,
        user: { id: user.id, username: user.username, email: user.email, role: user.role, displayName: user.displayName },
      },
    });
  });

  // Live SSO sessions (the server-side sessions SSO sign-ins started)
  app.get('/api/v1/sso/sessions', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const now = Date.now();
    const live = (await store.all<Session>('auth_sessions'))
      .filter((x) => x.method === 'sso' && !x.revokedAt && Date.parse(x.expiresAt) > now)
      .sort((a, b) => inTextOrder(b.createdAt, a.createdAt));
    const sessions = await Promise.all(live.map(async (x) => ({
      sessionId: x.id,
      userId: x.userId,
      email: (await findUserById(x.userId))?.email ?? x.username ?? x.userId,
      provider: x.provider ?? 'sso',
      createdAt: x.createdAt,
      expiresAt: x.expiresAt,
    })));
    return reply.send({ data: sessions, total: sessions.length });
  });

  // End an SSO session (its token stops working at once)
  app.delete<{ Params: { id: string } }>('/api/v1/sso/sessions/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const session = await store.get<Session>('auth_sessions', request.params.id);
    if (!session || session.method !== 'sso' || !(await revokeSession(session.id))) {
      return reply.status(404).send({ error: 'Not Found', message: 'No live SSO session with that ID.' });
    }
    return reply.status(204).send();
  })
}
