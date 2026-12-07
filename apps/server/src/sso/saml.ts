/**
 * @module @recurrsive/server/sso/saml
 *
 * SAML 2.0 service-provider logic built on `@node-saml/node-saml`, which
 * verifies the XML signature against the IdP certificate and checks the
 * audience, issuer, validity window, InResponseTo and assertion replay.
 *
 * No SAML XML is parsed by hand here: everything this module returns comes
 * from the verified assertion.
 */

import { SAML, ValidateInResponseTo, InMemoryCacheProvider } from '@node-saml/node-saml';
import type { Profile } from '@node-saml/node-saml';
import type { Role } from '../middleware/rbac.js';

/** Persisted per-provider SAML configuration (admin-managed). */
export interface SSOConfig {
  provider: string;
  displayName: string;
  /** Entity ID of the identity provider; responses must be issued by it. */
  entityId: string;
  /** IdP single sign-on URL (HTTP-Redirect binding). */
  ssoUrl: string;
  /** IdP signing certificate (PEM or base64 body). Required. */
  certificate: string;
  attributeMapping: {
    userId: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    groups: string;
  };
  autoProvision: boolean;
  defaultRole: Role;
  groupRoleMapping: Record<string, Role>;
  createdAt: string;
  updatedAt: string;
}

/** Identity extracted from a verified SAML assertion. */
export interface SAMLAssertion {
  id: string;
  issuer: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  groups: string[];
  attributes: Record<string, string>;
  issuedAt: string;
  expiresAt: string;
}

const ROLE_LEVEL: Record<Role, number> = { viewer: 1, analyst: 2, admin: 3 };

/** Thrown when SSO cannot run because the server is not configured for it. */
export class SSOConfigurationError extends Error {}

/**
 * Public base URL of this server (e.g. `https://recurrsive.example.com`).
 * Required for SSO: the ACS URL and SP entity ID must not be derived from
 * the request's Host header, which the client controls.
 */
export function publicBaseUrl(): string {
  const raw = process.env['PUBLIC_URL'];
  if (!raw) {
    throw new SSOConfigurationError('SSO requires PUBLIC_URL (the externally reachable base URL of this server).');
  }
  const url = new URL(raw);
  if (url.protocol !== 'https:' && process.env['NODE_ENV'] === 'production') {
    throw new SSOConfigurationError('PUBLIC_URL must use https in production.');
  }
  return url.origin;
}

export function acsUrl(provider: string): string {
  return `${publicBaseUrl()}/api/v1/sso/callback/${encodeURIComponent(provider)}`;
}

export function spEntityId(provider: string): string {
  return `${publicBaseUrl()}/api/v1/sso/metadata/${encodeURIComponent(provider)}`;
}

/**
 * One SAML instance per provider configuration version, so the
 * InResponseTo and replay caches survive between login and callback.
 * Single-process cache: multi-instance deployments need a shared
 * CacheProvider (tracked with the Postgres persistence work).
 */
const instances = new Map<string, { version: string; saml: SAML }>();

function samlFor(config: SSOConfig): SAML {
  const version = `${config.updatedAt}|${publicBaseUrl()}`;
  const cached = instances.get(config.provider);
  if (cached && cached.version === version) return cached.saml;

  if (!config.certificate?.trim()) {
    throw new SSOConfigurationError(`SSO provider "${config.provider}" has no IdP signing certificate.`);
  }
  const saml = new SAML({
    callbackUrl: acsUrl(config.provider),
    entryPoint: config.ssoUrl,
    issuer: spEntityId(config.provider),
    audience: spEntityId(config.provider),
    idpIssuer: config.entityId,
    idpCert: config.certificate,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: 10 * 60 * 1000,
    rejectReplayedAssertions: true,
    cacheProvider: new InMemoryCacheProvider({ keyExpirationPeriodMs: 10 * 60 * 1000 }),
    acceptedClockSkewMs: 60 * 1000,
    maxAssertionAgeMs: 10 * 60 * 1000,
  });
  instances.set(config.provider, { version, saml });
  return saml;
}

/** Build the IdP redirect URL; the request ID is remembered for InResponseTo. */
export async function buildLoginUrl(config: SSOConfig, relayState = ''): Promise<string> {
  return samlFor(config).getAuthorizeUrlAsync(relayState, {});
}

function attr(profile: Profile, name: string | undefined): string | string[] | undefined {
  if (!name) return undefined;
  const value = profile[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return undefined;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Highest-privilege role mapped from the user's groups, else the provider default. */
export function resolveRole(config: Pick<SSOConfig, 'defaultRole' | 'groupRoleMapping'>, groups: readonly string[]): Role {
  let role: Role | undefined;
  for (const group of groups) {
    const mapped = config.groupRoleMapping?.[group];
    if (mapped && (!role || ROLE_LEVEL[mapped] > ROLE_LEVEL[role])) role = mapped;
  }
  return role ?? config.defaultRole ?? 'viewer';
}

/**
 * Verify a POSTed SAMLResponse and return the identity it asserts.
 * Throws if the signature, audience, issuer, timing, replay or InResponseTo check fails.
 */
export async function verifySAMLResponse(config: SSOConfig, samlResponse: string): Promise<SAMLAssertion> {
  const { profile } = await samlFor(config).validatePostResponseAsync({ SAMLResponse: samlResponse });
  if (!profile) throw new Error('SAML response carried no assertion.');

  const map: Partial<SSOConfig['attributeMapping']> = config.attributeMapping ?? {};
  const email = first(attr(profile, map.email)) ?? profile.email ?? profile.mail ?? profile.nameID;
  if (!email) throw new Error('SAML assertion has no email or NameID.');

  const groupsRaw = attr(profile, map.groups);
  const groups = (Array.isArray(groupsRaw) ? groupsRaw : groupsRaw ? groupsRaw.split(',') : [])
    .map((g) => g.trim())
    .filter(Boolean);

  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile)) {
    if (typeof value === 'string') attributes[key] = value;
    else if (Array.isArray(value) && value.every((v) => typeof v === 'string')) attributes[key] = value.join(',');
  }

  const now = new Date();
  return {
    id: profile.ID ?? `${config.provider}:${profile.nameID}:${now.getTime()}`,
    issuer: profile.issuer,
    userId: `sso-${config.provider}-${email.replace(/[^a-zA-Z0-9]/g, '-')}`,
    email,
    firstName: first(attr(profile, map.firstName)) ?? email.split('@')[0] ?? 'User',
    lastName: first(attr(profile, map.lastName)) ?? '',
    role: resolveRole(config, groups),
    groups,
    attributes,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 8 * 3600 * 1000).toISOString(),
  };
}
