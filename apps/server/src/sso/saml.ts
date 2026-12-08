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
  /** Whether a group of the person is mapped to that role (else it is the provider's default for new accounts). */
  roleFromGroups: boolean;
  groups: string[];
  attributes: Record<string, string>;
  issuedAt: string;
  expiresAt: string;
}

const ROLE_LEVEL: Record<Role, number> = { viewer: 1, analyst: 2, admin: 3 };

/** Thrown when SSO cannot run because the server is not configured for it. */
export class SSOConfigurationError extends Error {}

/** A verified assertion that still cannot sign anyone in, with a reason an admin can act on. */
export class SSOAssertionError extends Error {}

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

/**
 * Address of the dashboard people sign in to (e.g. `https://app.example.com`):
 * where the browser is sent once an assertion is verified. `DASHBOARD_URL`, or
 * the one origin `CORS_ORIGIN` lists (several origins need `DASHBOARD_URL`).
 */
export function dashboardBaseUrl(): string {
  const origins = (process.env['CORS_ORIGIN'] ?? '').split(',').map((o) => o.trim()).filter((o) => o && o !== '*');
  const raw = process.env['DASHBOARD_URL'] || (origins.length === 1 ? origins[0] : undefined);
  if (!raw) {
    throw new SSOConfigurationError('SSO requires DASHBOARD_URL (the address of the dashboard people sign in to), or a CORS_ORIGIN that lists exactly one origin.');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SSOConfigurationError('DASHBOARD_URL is not a URL.');
  }
  if (url.protocol !== 'https:' && process.env['NODE_ENV'] === 'production') {
    throw new SSOConfigurationError('DASHBOARD_URL must use https in production.');
  }
  return url.origin;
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

/**
 * Attribute names identity providers use when no mapping names another: the
 * short names (Okta, Google, most custom apps), the claim URIs Entra ID sends
 * by default, and the LDAP object identifiers.
 */
const WELL_KNOWN = {
  email: ['email', 'mail', 'emailaddress', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'urn:oid:0.9.2342.19200300.100.1.3'],
  firstName: ['givenName', 'givenname', 'firstName', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname', 'urn:oid:2.5.4.42'],
  lastName: ['sn', 'surname', 'lastName', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname', 'urn:oid:2.5.4.4'],
  groups: ['groups', 'memberOf', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups', 'http://schemas.xmlsoap.org/claims/Group'],
} as const;

/** The value of the mapped attribute, else of the first well-known name the assertion carries. */
function claim(profile: Profile, mapped: string | undefined, kind: keyof typeof WELL_KNOWN): string | string[] | undefined {
  for (const name of [mapped, ...WELL_KNOWN[kind]]) {
    const value = attr(profile, name);
    if (value !== undefined && value.length > 0) return value;
  }
  return undefined;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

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
  // An account is its email: an assertion whose only identifier is an opaque NameID names nobody
  const email = [first(claim(profile, map.email, 'email')), profile.nameID].find((v): v is string => typeof v === 'string' && EMAIL.test(v.trim()))?.trim();
  if (!email) throw new SSOAssertionError('The identity provider sent no email address for this person. Send it as the NameID or as an attribute (email, mail), or name the attribute that holds it in the provider\'s settings.');

  const groupsRaw = claim(profile, map.groups, 'groups');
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
    firstName: first(claim(profile, map.firstName, 'firstName')) ?? email.split('@')[0] ?? 'User',
    lastName: first(claim(profile, map.lastName, 'lastName')) ?? '',
    role: resolveRole(config, groups),
    roleFromGroups: groups.some((g) => config.groupRoleMapping?.[g] !== undefined),
    groups,
    attributes,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 8 * 3600 * 1000).toISOString(),
  };
}
