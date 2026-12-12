/**
 * @module Platform API
 *
 * SAML single sign-on, and the server's backups.
 */

import { apiFetch, apiFetchBody, apiFetchPage, apiSend, seg } from './client';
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

/** The addresses entered at the identity provider for a provider; null when the server cannot run single sign-on (`problem` says why). */
export type ServiceProviderAddresses = { acsUrl: string; entityId: string; metadataUrl: string };

/** `GET /api/v1/sso/service-provider/:id` (admin): what to enter at the identity provider for a provider id, before it is saved. */
export async function getSsoAddresses(id: string): Promise<{ addresses: ServiceProviderAddresses | null; problem: string | null }> {
  const body: { data: ServiceProviderAddresses | null; problem?: unknown } = await apiFetchBody(`/api/v1/sso/service-provider/${seg(id)}`);
  return { addresses: body.data, problem: typeof body.problem === 'string' ? body.problem : null };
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

// ─── Backups ────────────────────────────────────────────────────────────────

/** A backup the server keeps: a directory named for its moment, holding the store and each project's graph. */
export interface Backup {
  name: string;
  taken_at: string;
  /** What holds the server's state: a SQLite file copied into the backup, or PostgreSQL (backed up with pg_dump, not here). */
  store: 'sqlite' | 'postgres';
  files: Array<{ file: string; bytes: number }>;
  bytes: number;
}

/** The backups kept, newest first, with the settings in force. */
export interface Backups {
  data: Backup[];
  total: number;
  /** Where on the server's disk they are kept. */
  directory: string;
  /** How many are kept. */
  keep: number;
  /** Hours between the backups the server takes by itself; 0 when it takes none. */
  every_hours: number;
}

/** `GET /api/v1/backups` (admin). */
export function getBackups(): Promise<Backups> {
  return apiFetchBody<Backups>('/api/v1/backups');
}

/** `POST /api/v1/backups` (admin): take one now. */
export function takeBackup(): Promise<Backup & { removed: string[]; note?: string }> {
  return apiFetch('/api/v1/backups', { method: 'POST' });
}
