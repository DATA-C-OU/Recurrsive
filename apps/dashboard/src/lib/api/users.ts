/**
 * @module Users & account API
 *
 * Users, invites, first-run setup status, the signed-in account's sessions,
 * password and API keys.
 */

import { apiFetch, apiFetchPage, apiSend, seg } from './client';
import type { Role } from '../auth-context';

// ─── Users ───────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  username: string;
  email: string;
  role: Role;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  authMethod?: string;
  status?: 'active' | 'disabled' | string;
  lastLoginAt?: string;
}

export interface UserInput {
  username: string;
  email: string;
  password: string;
  role: Role;
  displayName?: string;
}

/** `GET /api/v1/users` */
export async function getUsers(): Promise<User[]> {
  return (await apiFetchPage<User>('/api/v1/users')).data;
}

/** `POST /api/v1/users` */
export function createUser(input: UserInput): Promise<User> {
  return apiFetch<User>('/api/v1/users', { method: 'POST', body: input });
}

/** `PUT /api/v1/users/:id` */
export function updateUser(
  id: string,
  changes: Partial<Pick<User, 'email' | 'role' | 'displayName' | 'status'>>,
): Promise<User> {
  return apiFetch<User>(`/api/v1/users/${seg(id)}`, { method: 'PUT', body: changes });
}

/** `DELETE /api/v1/users/:id` */
export function deleteUser(id: string): Promise<void> {
  return apiSend(`/api/v1/users/${seg(id)}`, { method: 'DELETE' });
}

/** `PUT /api/v1/users/:id/reset-password` (min. 8 characters). */
export function resetUserPassword(id: string, password: string): Promise<void> {
  return apiSend(`/api/v1/users/${seg(id)}/reset-password`, { method: 'PUT', body: { password } });
}

// ─── Invites ─────────────────────────────────────────────────────────────────

export interface Invite {
  id: string;
  email: string;
  role: Role;
  invitedBy: string;
  /** Only in the answer to creating the invite: the server keeps a hash, so the link is shown once. */
  token?: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired' | string;
  createdAt: string;
  expiresAt: string;
}

/** `GET /api/v1/invites` */
export async function getInvites(): Promise<Invite[]> {
  return (await apiFetchPage<Invite>('/api/v1/invites')).data;
}

/** `POST /api/v1/invites` */
export function createInvite(email: string, role: Role): Promise<Invite> {
  return apiFetch<Invite>('/api/v1/invites', { method: 'POST', body: { email, role } });
}

/** `DELETE /api/v1/invites/:id` */
export function revokeInvite(id: string): Promise<void> {
  return apiSend(`/api/v1/invites/${seg(id)}`, { method: 'DELETE' });
}

/** `GET /api/v1/invites/:token/validate` (public). */
export function validateInvite(token: string): Promise<{ email: string; role: Role; expiresAt: string }> {
  return apiFetch(`/api/v1/invites/${seg(token)}/validate`);
}

// ─── First-run setup ─────────────────────────────────────────────────────────

export interface SetupStatus {
  setupRequired: boolean;
  hasUsers: boolean;
  tokenRequired: boolean;
}

/** `GET /api/v1/setup/status` (public). */
export function getSetupStatus(): Promise<SetupStatus> {
  return apiFetch<SetupStatus>('/api/v1/setup/status');
}

// ─── Signed-in account ───────────────────────────────────────────────────────

export interface Me {
  id: string;
  role: Role;
  authMethod?: string;
  displayName?: string;
  username?: string;
  email?: string;
}

export interface Session {
  id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  ip_address?: string;
  user_agent?: string;
  method?: string;
  current: boolean;
}

/** `GET /api/v1/auth/me` */
export function getMe(): Promise<Me> {
  return apiFetch<Me>('/api/v1/auth/me');
}

/** `GET /api/v1/auth/sessions` — this user's active sessions. */
export function getSessions(): Promise<Session[]> {
  return apiFetch<Session[]>('/api/v1/auth/sessions');
}

/** `DELETE /api/v1/auth/sessions/:id` — sign out one session. */
export function revokeSession(id: string): Promise<void> {
  return apiSend(`/api/v1/auth/sessions/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/auth/sessions/revoke-others` — sign out every other session. */
export function revokeOtherSessions(): Promise<{ revoked: number }> {
  return apiFetch<{ revoked: number }>('/api/v1/auth/sessions/revoke-others', { method: 'POST' });
}

/**
 * `PUT /api/v1/auth/change-password`. The server answers 401 for a wrong
 * current password, so this call must not end the session on 401.
 */
export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiSend('/api/v1/auth/change-password', {
    method: 'PUT',
    body: { currentPassword, newPassword },
    signOutOn401: false,
  });
}

// ─── API keys (personal: each acts for the person who created it) ───────────

export interface ApiKeyInfo {
  id: string;
  name: string;
  userId: string;
  /** Username of the owner (null once the owner no longer exists). */
  owner: string | null;
  /** The most the key may do; it never exceeds its owner's current role. */
  role: Role;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

/** `GET /api/v1/api-keys`: your keys, or (`all`, admins) every key in the workspace. */
export async function getApiKeys(options: { all?: boolean } = {}): Promise<ApiKeyInfo[]> {
  return (await apiFetchPage<ApiKeyInfo>(`/api/v1/api-keys${options.all ? '?all=true' : ''}`)).data;
}

/** `POST /api/v1/api-keys` — the raw key is returned once. */
export function createApiKey(name: string, expiresAt: string | null = null): Promise<{ id: string; key: string; info: ApiKeyInfo }> {
  return apiFetch('/api/v1/api-keys', { method: 'POST', body: { name, expiresAt } });
}

/** `DELETE /api/v1/api-keys/:id` */
export function revokeApiKey(id: string): Promise<void> {
  return apiSend(`/api/v1/api-keys/${seg(id)}`, { method: 'DELETE' });
}

// ─── Repository access (admin) ───────────────────────────────────────────────

/** A stored read-only git token: the token itself is never returned. */
export interface GitCredentialInfo {
  host: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  lastUsedAt: string | null;
}

/** `GET /api/v1/git-credentials` */
export async function getGitCredentials(): Promise<GitCredentialInfo[]> {
  return (await apiFetchPage<GitCredentialInfo>('/api/v1/git-credentials')).data;
}

/** `PUT /api/v1/git-credentials/:host` */
export function setGitCredential(host: string, token: string, username?: string): Promise<GitCredentialInfo> {
  return apiFetch(`/api/v1/git-credentials/${seg(host)}`, { method: 'PUT', body: username ? { token, username } : { token } });
}

/** `DELETE /api/v1/git-credentials/:host` */
export function deleteGitCredential(host: string): Promise<void> {
  return apiSend(`/api/v1/git-credentials/${seg(host)}`, { method: 'DELETE' });
}

// ─── Re-analysis on push (admin) ─────────────────────────────────────────────

export interface PushHookInfo {
  configured: boolean;
  createdAt: string | null;
  createdBy: string | null;
  /** Where GitHub sends deliveries (null when the server's PUBLIC_URL is not set). */
  url: string | null;
  path: string;
}

export interface PushDelivery {
  id: string;
  at: string;
  event: string;
  repository: string | null;
  ref: string | null;
  result: 'queued' | 'analyzed' | 'already_queued' | 'ignored' | 'rejected' | 'failed';
  message: string;
  /** The projects this delivery queued (or would have, when already waiting). */
  projects: Array<{ id: string; name: string }>;
}

/** `GET /api/v1/push-hook` */
export function getPushHook(): Promise<PushHookInfo> {
  return apiFetch<PushHookInfo>('/api/v1/push-hook');
}

/** `POST /api/v1/push-hook/secret`: the secret is returned once. */
export function rotatePushSecret(): Promise<PushHookInfo & { secret: string }> {
  return apiFetch('/api/v1/push-hook/secret', { method: 'POST' });
}

/** `DELETE /api/v1/push-hook` */
export function disablePushHook(): Promise<void> {
  return apiSend('/api/v1/push-hook', { method: 'DELETE' });
}

/** `GET /api/v1/push-hook/deliveries` */
export async function getPushDeliveries(): Promise<PushDelivery[]> {
  return (await apiFetchPage<PushDelivery>('/api/v1/push-hook/deliveries')).data;
}
