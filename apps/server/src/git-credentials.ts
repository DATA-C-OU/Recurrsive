/**
 * Read-only credentials for cloning private repositories, one per git host.
 *
 * - Stored encrypted (AES-256-GCM with SECRETS_ENCRYPTION_KEY); the API
 *   never returns the token, only its host, user name and dates.
 * - Handed to git through environment config (GIT_CONFIG_*), scoped to
 *   `https://<host>/`, so the token is never in the process arguments, the
 *   clone URL, the project record or the logs.
 */

import { store } from './store.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { inTextOrder } from '#core';

const TABLE = 'git_credentials';

interface StoredCredential {
  host: string;
  username: string;
  token: string; // encrypted
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  lastUsedAt: string | null;
}

export interface GitCredentialInfo {
  host: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  lastUsedAt: string | null;
}

/** A host name as git sees it in https URLs: lower case, optional port, nothing else. */
export function normalizeHost(input: string): string | null {
  const host = input.trim().toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/.test(host) ? host : null;
}

function info(c: StoredCredential): GitCredentialInfo {
  return { host: c.host, username: c.username, createdAt: c.createdAt, updatedAt: c.updatedAt, createdBy: c.createdBy, lastUsedAt: c.lastUsedAt };
}

export async function listGitCredentials(): Promise<GitCredentialInfo[]> {
  return (await store.all<StoredCredential>(TABLE)).map(info).sort((a, b) => inTextOrder(a.host, b.host));
}

export async function setGitCredential(host: string, username: string, token: string, by: string): Promise<GitCredentialInfo> {
  const now = new Date().toISOString();
  const existing = await store.get<StoredCredential>(TABLE, host);
  const record: StoredCredential = {
    host, username, token: encryptSecret(token), createdAt: existing?.createdAt ?? now, updatedAt: now, createdBy: existing?.createdBy ?? by, lastUsedAt: existing?.lastUsedAt ?? null,
  };
  await store.set(TABLE, host, record);
  return info(record);
}

export async function deleteGitCredential(host: string): Promise<boolean> {
  return store.delete(TABLE, host);
}

/**
 * Environment for a git process that clones `url`: the matching host's
 * credential as an Authorization header scoped to that host, plus no
 * interactive prompts. Empty object when no credential matches.
 */
export async function gitAuthEnv(url: string): Promise<Record<string, string>> {
  const base: Record<string, string> = { GIT_TERMINAL_PROMPT: '0' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return base;
  }
  const host = parsed.host.toLowerCase();
  const credential = await store.get<StoredCredential>(TABLE, host);
  if (!credential || parsed.protocol !== 'https:') return base;
  let token: string;
  try {
    token = decryptSecret(credential.token);
  } catch {
    throw new Error(`The stored token for ${host} cannot be read (SECRETS_ENCRYPTION_KEY changed since it was saved). An admin must save it again under Settings → Repository access.`);
  }
  await store.set(TABLE, host, { ...credential, lastUsedAt: new Date().toISOString() });
  return signedFor(host, { username: credential.username, token });
}

/** The environment of a git process that signs in to one host, and asks nobody: the token is in no argument and no address. */
export const signedFor = (host: string, { username, token }: { username: string; token: string }): Record<string, string> => ({
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: `http.https://${host}/.extraHeader`,
  GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${username}:${token}`).toString('base64')}`,
});

/** Turn git's authentication failures into an instruction a person can act on. */
export function explainCloneFailure(url: string, message: string): string {
  let host = 'the git host';
  try {
    host = new URL(url).host;
  } catch {
    // keep the generic name
  }
  const missingBranch = /Remote branch (\S+) not found/.exec(message);
  if (missingBranch) return `Could not clone ${url}: it has no branch ${missingBranch[1]}.`;
  if (/Authentication failed|could not read Username|terminal prompts disabled|HTTP 40[13]|403|401|Repository not found|not found/i.test(message)) {
    return `Could not clone ${url}: the repository is private or does not exist. If it is private, an admin can add a read-only token for ${host} under Settings → Repository access.`;
  }
  return `Could not clone ${url}: ${message.split('\n').filter(Boolean).slice(-1)[0] ?? message}`;
}
