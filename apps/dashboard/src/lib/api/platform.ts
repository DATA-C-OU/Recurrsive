/**
 * @module Platform API
 *
 * Secrets and SAML single sign-on.
 */

import { apiFetch, apiFetchPage, apiSend, seg } from './client';
import type { Role } from '../auth-context';

// ─── Secrets ─────────────────────────────────────────────────────────────────

export interface Secret {
  id: string;
  key: string;
  description: string;
  backend: 'local' | 'vault' | 'aws' | 'azure' | 'gcp' | string;
  version: number;
  tags: string[];
  createdBy: string;
  lastRotated: string | null;
  rotationIntervalDays: number;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SecretAuditEntry {
  id: string;
  secretId: string;
  secretKey: string;
  action: string;
  actor: string;
  timestamp: string;
}

/** `GET /api/v1/secrets` — metadata only; values are never returned. */
export async function getSecrets(): Promise<Secret[]> {
  return (await apiFetchPage<Secret>('/api/v1/secrets')).data;
}

/** `GET /api/v1/secrets/audit/log` */
export async function getSecretAuditLog(): Promise<SecretAuditEntry[]> {
  return (await apiFetchPage<SecretAuditEntry>('/api/v1/secrets/audit/log')).data;
}

/** `POST /api/v1/secrets` */
export function createSecret(input: { key: string; value: string; description?: string }): Promise<Secret> {
  return apiFetch<Secret>('/api/v1/secrets', { method: 'POST', body: input });
}

/** `DELETE /api/v1/secrets/:id` */
export function deleteSecret(id: string): Promise<void> {
  return apiSend(`/api/v1/secrets/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/secrets/:id/rotate` — stores `newValue` as the next version. */
export function rotateSecret(id: string, newValue: string): Promise<Secret> {
  return apiFetch<Secret>(`/api/v1/secrets/${seg(id)}/rotate`, { method: 'POST', body: { newValue } });
}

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
