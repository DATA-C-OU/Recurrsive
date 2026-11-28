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
  createdAt: string;
}

export interface SsoProviderInput {
  displayName?: string;
  entityId: string;
  ssoUrl: string;
  certificate: string;
  defaultRole?: Role;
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
