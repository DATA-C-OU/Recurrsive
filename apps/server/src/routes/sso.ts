/**
 * @module @recurrsive/server/routes/sso
 *
 * SSO/SAML integration routes.
 *
 * Provides SAML 2.0 Single Sign-On support with configurable identity
 * providers (Okta, Auth0, Azure AD, Google Workspace). Parses real
 * SAML responses (base64-decoded XML) and validates assertions.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { nowISO } from '@recurrsive/core';
import { issueSessionToken, authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { AccountConflictError, findOrCreateSSOUser, findUserById, listUsers } from '../middleware/users.js';
import type { PublicUser } from '../middleware/users.js';
import { revokeSession, revokeUserSessions, type Session } from '../middleware/sessions.js';
import { generateServiceProviderMetadata } from '@node-saml/node-saml';
import {
  acsUrl,
  buildLoginUrl,
  verifySAMLResponse,
  spEntityId,
  SSOConfigurationError,
} from '../sso/saml.js';
import type { SSOConfig, SAMLAssertion } from '../sso/saml.js';

export type { SSOConfig, SAMLAssertion } from '../sso/saml.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Supported identity providers. */
export type IdentityProvider = 'okta' | 'auth0' | 'azure-ad' | 'google-workspace' | 'custom';

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export async function registerSSORoutes(app: FastifyInstance): Promise<void> {
  // List SSO configurations
  app.get('/api/v1/sso/providers', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const allConfigs = await store.all<SSOConfig & { _storeId?: string }>('sso_configs');

    // We need the store key (provider id) for the response. Since the store
    // doesn't return keys, we reconstruct from the list query. The configs
    // are keyed by provider id in the store, so we use a list approach.
    // Instead, we query the raw DB through the store's all + pair with IDs.
    // The simplest approach: iterate known IDs. But we don't know them.
    // Use store.list which gives us data but not keys. We'll embed the key
    // as part of the stored object instead.

    // Since we need the ID (key) alongside data, and the store API returns
    // just the data, we include the provider key as part of the config.
    // We use the `provider` field as the display key or query each provider.
    // Actually, looking at the original code, the key was the provider name
    // (e.g., 'okta') and the data already contains the provider field.

    // Since configs are stored with their provider as the key, and we need
    // to iterate them with their keys, we'll reconstruct by listing all
    // configs and using config.provider as the id (since keys match providers).
    const providers = allConfigs.map((config) => ({
      id: config.provider,
      provider: config.provider,
      displayName: config.displayName,
      entityId: config.entityId,
      ssoUrl: config.ssoUrl,
      autoProvision: config.autoProvision,
      defaultRole: config.defaultRole,
      createdAt: config.createdAt,
    }));

    return reply.send({ data: providers, total: providers.length });
  });

  // Get SSO config details
  app.get<{ Params: { id: string } }>('/api/v1/sso/providers/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.id);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not found' });
    return reply.send({ data: config });
  });

  // Create/Update SSO config
  app.put<{ Params: { id: string } }>('/api/v1/sso/providers/:id', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        properties: {
          issuer: { type: 'string' },
          entityId: { type: 'string' },
          ssoUrl: { type: 'string' },
          certificate: { type: 'string' },
          enabled: { type: 'boolean' },
          allowedDomains: { type: 'array', items: { type: 'string' } },
          defaultRole: { type: 'string', enum: ['admin', 'analyst', 'viewer'] },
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
      attributeMapping: body.attributeMapping ?? existing?.attributeMapping ?? {
        userId: 'nameidentifier', email: 'emailaddress',
        firstName: 'givenname', lastName: 'surname',
        role: 'role', groups: 'groups',
      },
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
    return reply.status(existing ? 200 : 201).send({ data: config });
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
    for (const u of users) {
      if (u.authMethod === 'sso' && u.ssoProvider === request.params.id) await revokeUserSessions(u.id);
    }
    return reply.status(204).send();
  });

  // Initiate SSO login (redirect to IdP)
  app.get<{ Params: { provider: string } }>('/api/v1/sso/login/:provider', async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.provider);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not configured' });

    let redirectUrl: string;
    try {
      redirectUrl = await buildLoginUrl(config);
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

  // SSO callback (process SAML response)
  app.post<{ Params: { provider: string } }>('/api/v1/sso/callback/:provider', {
    schema: {
      body: {
        type: 'object',
        required: ['SAMLResponse'],
        properties: {
          SAMLResponse: { type: 'string', minLength: 1 },
        },
      },
    },
  }, async (request, reply) => {
    const config = await store.get<SSOConfig>('sso_configs', request.params.provider);
    if (!config) return reply.status(404).send({ error: 'Not Found', message: 'SSO provider not configured' });

    const body = request.body as { SAMLResponse?: string };
    if (!body.SAMLResponse) {
      return reply.status(400).send({ error: 'Bad Request', message: 'SAMLResponse is required' });
    }

    // Verify signature, audience, issuer, timing, replay and InResponseTo
    let assertion: SAMLAssertion;
    try {
      assertion = await verifySAMLResponse(config, body.SAMLResponse);
    } catch (err) {
      if (err instanceof SSOConfigurationError) {
        return reply.status(503).send({ error: 'Service Unavailable', message: err.message });
      }
      request.log.warn({ provider: request.params.provider, err: err instanceof Error ? err.message : String(err) }, 'SAML response rejected');
      return reply.status(401).send({ error: 'Unauthorized', message: 'SAML response could not be verified' });
    }

    const role = assertion.role;

    // Auto-provision or find existing user in the user store
    const autoProvision = config.autoProvision !== false;
    let ssoUser: PublicUser | null;
    try {
      ssoUser = await findOrCreateSSOUser(
        request.params.provider,
        assertion.email,
        assertion.firstName,
        assertion.lastName,
        role,
        autoProvision,
      );
    } catch (err) {
      if (err instanceof AccountConflictError) {
        return reply.status(409).send({ error: 'Conflict', message: err.message, code: err.code });
      }
      throw err;
    }

    // Only an active Recurrsive account signs in: never one disabled here, never an identity with no account
    if (!ssoUser) {
      return reply.status(403).send({ error: 'Forbidden', message: `No Recurrsive account for ${assertion.email}; an admin can invite you or turn on automatic provisioning for this provider.` });
    }
    if (ssoUser.status !== 'active') {
      return reply.status(403).send({ error: 'Forbidden', message: 'This account is disabled in Recurrsive.' });
    }
    const userId = ssoUser.id;
    const username = ssoUser.username;

    // A server-side session like any sign-in (revocable, listed, ended on logout); the token is never stored
    const { token, session } = await issueSessionToken({ id: userId, role, username }, request, 'sso', request.params.provider);
    const sessionId = session.id;

    return reply.send({
      data: {
        token,
        sessionId,
        user: {
          id: userId,
          email: assertion.email,
          name: `${assertion.firstName} ${assertion.lastName}`,
          role,
          groups: assertion.groups,
          provider: request.params.provider,
          attributes: assertion.attributes,
        },
        expiresAt: assertion.expiresAt,
      },
    });
  });

  // Live SSO sessions (the server-side sessions SSO sign-ins started)
  app.get('/api/v1/sso/sessions', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const now = Date.now();
    const live = (await store.all<Session>('auth_sessions'))
      .filter((x) => x.method === 'sso' && !x.revokedAt && Date.parse(x.expiresAt) > now)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
