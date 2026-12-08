/**
 * @module Platform API
 *
 * SAML single sign-on.
 */

import { apiFetch, apiFetchPage, apiSend, seg } from './client';
import type { Role } from '../auth-context';

// ─── SAML SSO ────────────────────────────────────────────────────────────────

export interface SsoProvider {
  id: string;
  provider: string;
  displayName: string;
  entityId: string;
  ssoUrl: string;
  autoProvision: boolean;
  defaultRole: Role;
  /** The identity provider's groups that give a role here. */
  groupRoleMapping: Record<string, Role>;
  createdAt: string;
  /** What to enter at the identity provider; null while the server lacks PUBLIC_URL. */
  serviceProvider: { acsUrl: string; entityId: string; metadataUrl: string } | null;
}

export interface SsoProviderInput {
  displayName?: string;
  entityId: string;
  ssoUrl: string;
  certificate: string;
  autoProvision?: boolean;
  defaultRole?: Role;
  groupRoleMapping?: Record<string, Role>;
}

/** A provider as a login page offers it. */
export interface SsoSignInProvider {
  id: string;
  displayName: string;
}

export interface SsoSession {
  sessionId: string;
  userId: string;
  email: string;
  provider: string;
  createdAt: string;
  expiresAt: string;
}

/** `GET /api/v1/sso/providers` */
export async function getSsoProviders(): Promise<SsoProvider[]> {
  return (await apiFetchPage<SsoProvider>('/api/v1/sso/providers')).data;
}

/** `GET /api/v1/sso/providers`, with why SSO cannot run on this server as configured (null when it can). */
export async function getSsoSetup(): Promise<{ providers: SsoProvider[]; problem: string | null }> {
  const page: { data: SsoProvider[]; problem?: unknown } = await apiFetchPage<SsoProvider>('/api/v1/sso/providers');
  return { providers: page.data, problem: typeof page.problem === 'string' ? page.problem : null };
}

/** `GET /api/v1/sso/public` (public): the providers the login page offers. */
export async function getSsoSignInProviders(): Promise<SsoSignInProvider[]> {
  return (await apiFetchPage<SsoSignInProvider>('/api/v1/sso/public')).data;
}

/** `PUT /api/v1/sso/providers/:id` — create or update a SAML provider. */
export function saveSsoProvider(id: string, input: SsoProviderInput): Promise<unknown> {
  return apiFetch(`/api/v1/sso/providers/${seg(id)}`, { method: 'PUT', body: input });
}

/** `DELETE /api/v1/sso/providers/:id` */
export function deleteSsoProvider(id: string): Promise<void> {
  return apiSend(`/api/v1/sso/providers/${seg(id)}`, { method: 'DELETE' });
}

/** `GET /api/v1/sso/sessions` */
export async function getSsoSessions(): Promise<SsoSession[]> {
  return (await apiFetchPage<SsoSession>('/api/v1/sso/sessions')).data;
}

/** `DELETE /api/v1/sso/sessions/:id` */
export function revokeSsoSession(id: string): Promise<void> {
  return apiSend(`/api/v1/sso/sessions/${seg(id)}`, { method: 'DELETE' });
}
