/**
 * @module Users & account API
 *
 * The people of the workspace and the links that let them in, first-run setup
 * status, the signed-in account's sessions, password and API keys.
 */

import type { Agent } from './agents';
import { apiFetch, apiFetchPage, apiSend, seg } from './client';
import type { Role } from '../auth-context';

// ─── People ──────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  username: string;
  email: string;
  role: Role;
  displayName: string;
  createdAt: string;
  updatedAt: string;
  authMethod: 'local' | 'sso';
  /** The identity provider an SSO account signs in through. */
  ssoProvider?: string;
  status: 'active' | 'disabled';
}

/** An account with what it can get in with now. */
export interface Person extends User {
  lastSignInAt: string | null;
  /** How many browsers and devices are signed in to it. */
  sessions: number;
  apiKeys: number;
}

/** `GET /api/v1/users` */
export async function getPeople(): Promise<Person[]> {
  return (await apiFetchPage<Person>('/api/v1/users')).data;
}

/** `GET /api/v1/users/:id/access`: each session, each key and each agent. */
export function getAccess(id: string): Promise<{ sessions: Session[]; apiKeys: ApiKeyInfo[]; agents: Agent[] }> {
  return apiFetch(`/api/v1/users/${seg(id)}/access`);
}

/** `PUT /api/v1/users/:id` */
export function updateUser(id: string, changes: Partial<Pick<User, 'email' | 'role' | 'displayName' | 'status'>>): Promise<User> {
  return apiFetch<User>(`/api/v1/users/${seg(id)}`, { method: 'PUT', body: changes });
}

/** `DELETE /api/v1/users/:id` */
export function deleteUser(id: string): Promise<void> {
  return apiSend(`/api/v1/users/${seg(id)}`, { method: 'DELETE' });
}

/** `DELETE /api/v1/users/:id/sessions`: signed out of every browser. */
export function signOutEverywhere(id: string): Promise<{ revoked: number }> {
  return apiFetch(`/api/v1/users/${seg(id)}/sessions`, { method: 'DELETE' });
}

// ─── Links that let a person in ──────────────────────────────────────────────

/** A link as the answer that makes it has it: the server keeps a hash of the token, so it is shown this once. */
export interface MadeLink {
  id: string;
  token: string;
  expiresAt: string;
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  /** The username of whoever invited them; null when that account is gone. */
  invitedBy: string | null;
  status: 'pending' | 'expired';
  createdAt: string;
  expiresAt: string;
}

/** `GET /api/v1/invites`: those nobody has used. */
export async function getInvites(): Promise<Invite[]> {
  return (await apiFetchPage<Invite>('/api/v1/invites')).data;
}

/** `POST /api/v1/invites`: a link to join, in place of any the address had. */
export function createInvite(email: string, role: Role): Promise<Invite & MadeLink> {
  return apiFetch('/api/v1/invites', { method: 'POST', body: { email, role } });
}

/** `DELETE /api/v1/invites/:id` */
export function revokeInvite(id: string): Promise<void> {
  return apiSend(`/api/v1/invites/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/users/:id/password-link`: a link to a new password, in place of any the account had. */
export function createPasswordLink(id: string): Promise<MadeLink> {
  return apiFetch(`/api/v1/users/${seg(id)}/password-link`, { method: 'POST' });
}

/** What a link is for: to join, for an account to have a new password, or to sign in on a person's own computer. */
export interface OpenedLink {
  kind: 'join' | 'password' | 'sign-in';
  email: string;
  role: Role;
  /** The account's; null when the link makes one. */
  username: string | null;
  expiresAt: string;
}

/** `POST /api/v1/links/open` (public): looking does not use it. */
export function openLink(token: string): Promise<OpenedLink> {
  return apiFetch('/api/v1/links/open', { method: 'POST', body: { token } });
}

/** `POST /api/v1/links/use`, through `/api/auth/link`, which keeps the session in a cookie. */
export function acceptLink(chosen: { token: string; password?: string; username?: string; displayName?: string }): Promise<{ user: User }> {
  return apiFetch('/api/auth/link', { method: 'POST', body: chosen });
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
  /** The identity provider of an SSO sign-in. */
  provider?: string | null;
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

/** `GET /api/v1/api-keys`: your keys. */
export async function getApiKeys(): Promise<ApiKeyInfo[]> {
  return (await apiFetchPage<ApiKeyInfo>('/api/v1/api-keys')).data;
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
  /** Where a git host tells of a push (null when the server's PUBLIC_URL is not set). */
  url: string | null;
  path: string;
  hosts: PushHostToTell[];
}

/** What to enter in a git host for it to tell this server of a push. */
export interface PushHostToTell {
  id: string;
  name: string;
  /** Where in it, as its own pages call it. */
  where: string;
  /** Each field with what goes in it: `{url}` is this server's address, `{secret}` the secret. */
  enters: Array<{ field: string; value: string }>;
  /** How many projects here are on it, by their addresses. */
  projects: number;
}

export interface PushDelivery {
  id: string;
  at: string;
  /** The git host that told of it; none on what was kept before there was more than GitHub. */
  host?: string;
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
