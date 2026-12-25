/**
 * What a computer keeps of a sign-in: `~/.recurrsive/config`, readable by its
 * person alone. `recurrsive login` writes it; every program here that asks a
 * server reads it.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where a server is when nothing says otherwise. */
export const DEFAULT_SERVER_URL = 'http://localhost:3000';

/** Contents of `~/.recurrsive/config`. */
export interface UserConfig {
  /** Server the saved token was issued by. */
  server?: string;
  /** What `recurrsive login` gets in with, for an hour. */
  token?: string;
  /** What is traded for the next, by the program it was given to. */
  refresh?: string;
  clientId?: string;
  /** When the token ends, in milliseconds since 1970. */
  until?: number;
  /** Username the token belongs to. */
  username?: string;
  [key: string]: unknown;
}

/** What a sign-in gives: to be kept with the server it is for. */
export interface Login { server: string; token: string; refresh?: string; clientId?: string; until?: number }

/** Normalize a server URL (no trailing slash). */
export const normalizeServerUrl = (url: string): string => url.trim().replace(/\/+$/, '');

/** Directory holding the user config (`RECURRSIVE_CONFIG_DIR` overrides `~/.recurrsive`). */
export const userConfigDir = (): string => process.env['RECURRSIVE_CONFIG_DIR'] ?? join(homedir(), '.recurrsive');

/** Path of the user config file. */
export const userConfigPath = (): string => join(userConfigDir(), 'config');

/**
 * Read the user config: `{}` when there is none. One that is there and cannot
 * be read is an error, not an empty one: what is saved next would erase it.
 */
export function readUserConfig(): UserConfig {
  const path = userConfigPath();
  if (!existsSync(path)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as UserConfig;
    throw new Error('it holds no settings');
  } catch (err) {
    throw new Error(`${path} cannot be read (${err instanceof Error ? err.message : String(err)}). Correct it, or delete it and sign in again.`, { cause: err });
  }
}

/**
 * Write the user config with owner-only permissions (directory 0700, file
 * 0600): beside it first and then in its place, so that another program that
 * reads it meanwhile finds it whole.
 */
export function writeUserConfig(config: UserConfig): void {
  mkdirSync(userConfigDir(), { recursive: true, mode: 0o700 });
  const path = userConfigPath();
  const beside = `${path}.${process.pid}`;
  writeFileSync(beside, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(beside, path);
}

/** What `recurrsive login` saved; null when nobody is signed in. */
export function savedLogin(): Login | null {
  const { server, token, refresh, clientId, until } = readUserConfig();
  if (typeof token !== 'string' || !token) return null;
  return {
    server: normalizeServerUrl(typeof server === 'string' ? server : DEFAULT_SERVER_URL), token,
    ...(typeof refresh === 'string' && typeof clientId === 'string' && typeof until === 'number' ? { refresh, clientId, until } : {}),
  };
}

/** Keeps a sign-in in place of the one before it; null forgets it. The server stays the one that is asked. */
export function keepLogin(login: Login | null, username?: string): void {
  const { token: _token, refresh: _refresh, clientId: _clientId, until: _until, ...rest } = readUserConfig();
  writeUserConfig({ ...rest, ...(login ?? {}), ...(username ? { username } : {}) });
}
