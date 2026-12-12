/**
 * @module @recurrsive/cli/config
 *
 * User-level CLI settings (`~/.recurrsive/config`) and the HTTP client used by
 * every command that talks to the Recurrsive server.
 *
 * Server URL, in priority order:
 * 1. an explicit `--server` option (passed as `options.server`)
 * 2. `RECURRSIVE_API_URL`
 * 3. the `server` saved by `recurrsive login`
 * 4. `http://localhost:3000`
 *
 * Credentials, in priority order:
 * 1. `RECURRSIVE_API_KEY` → `X-API-Key` header
 * 2. `RECURRSIVE_API_TOKEN` → `Authorization: Bearer`
 * 3. the token saved by `recurrsive login` — sent only to the server it was
 *    issued by, so pointing the CLI at another server never leaks it.
 *
 * Every server response uses a `{ data: ... }` envelope; the helpers return the
 * unwrapped `data` and turn non-2xx responses into {@link ApiError}s carrying
 * the HTTP status and the server's own error message.
 *
 * @packageDocumentation
 */

import { VERSION } from '@recurrsive/core';
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

/** Fallback server URL when nothing else is configured. */
export const DEFAULT_SERVER_URL = 'http://localhost:3000';

// ---------------------------------------------------------------------------
// User config file (~/.recurrsive/config)
// ---------------------------------------------------------------------------

/** Contents of `~/.recurrsive/config`. */
export interface UserConfig {
  /** Server the saved token was issued by. */
  server?: string;
  /** Session token from `recurrsive login`. */
  token?: string;
  /** Username the token belongs to. */
  username?: string;
  [key: string]: unknown;
}

/** Directory holding the user config (`RECURRSIVE_CONFIG_DIR` overrides `~/.recurrsive`). */
export function userConfigDir(): string {
  return process.env['RECURRSIVE_CONFIG_DIR'] ?? join(homedir(), '.recurrsive');
}

/** Path of the user config file. */
export function userConfigPath(): string {
  return join(userConfigDir(), 'config');
}

/** Read the user config; returns `{}` when it is missing or unreadable. */
export function readUserConfig(): UserConfig {
  try {
    const path = userConfigPath();
    if (!existsSync(path)) return {};
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as UserConfig) : {};
  } catch {
    return {};
  }
}

/**
 * Write the user config with owner-only permissions (directory 0700, file 0600).
 * The mode is enforced with chmod as well, because `writeFileSync`'s `mode`
 * only applies when the file is created.
 */
export function writeUserConfig(config: UserConfig): void {
  const dir = userConfigDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = userConfigPath();
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** Normalize a server URL (no trailing slash). */
export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Resolve the server base URL (see module docs for the priority order). */
export function resolveServerUrl(override?: string): string {
  const url =
    override ??
    process.env['RECURRSIVE_API_URL'] ??
    readUserConfig().server ??
    DEFAULT_SERVER_URL;
  return normalizeServerUrl(url);
}

/** Where the credentials for a request came from. */
export type AuthSource = 'RECURRSIVE_API_KEY' | 'RECURRSIVE_API_TOKEN' | 'login' | 'none';

/** Resolved authentication headers for a request. */
export interface ResolvedAuth {
  headers: Record<string, string>;
  source: AuthSource;
}

/**
 * Resolve the credentials to send to `serverUrl`.
 *
 * The token saved by `recurrsive login` is only used when `serverUrl` is the
 * server it was issued by.
 */
export function resolveAuth(serverUrl: string): ResolvedAuth {
  const apiKey = process.env['RECURRSIVE_API_KEY'];
  if (apiKey) return { headers: { 'X-API-Key': apiKey }, source: 'RECURRSIVE_API_KEY' };

  const envToken = process.env['RECURRSIVE_API_TOKEN'];
  if (envToken) return { headers: { Authorization: `Bearer ${envToken}` }, source: 'RECURRSIVE_API_TOKEN' };

  const config = readUserConfig();
  if (typeof config.token === 'string' && config.token) {
    const issuedBy = normalizeServerUrl(typeof config.server === 'string' ? config.server : DEFAULT_SERVER_URL);
    if (issuedBy === normalizeServerUrl(serverUrl)) {
      return { headers: { Authorization: `Bearer ${config.token}` }, source: 'login' };
    }
  }
  return { headers: {}, source: 'none' };
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** A non-2xx response from the server. */
export class ApiError extends Error {
  constructor(
    /** HTTP status code. */
    public readonly status: number,
    /** HTTP method of the request. */
    public readonly method: string,
    /** Full request URL. */
    public readonly url: string,
    /** Server `message` field (or raw body) explaining the failure. */
    public readonly serverMessage: string,
    /** Server `error` field (short error name), when present. */
    public readonly serverError?: string,
    /** Server `code` field (machine-readable, e.g. PROJECT_REQUIRED), when present. */
    public readonly serverCode?: string,
  ) {
    super(`${method} ${url} → ${status}${serverError ? ` ${serverError}` : ''}${serverMessage ? `: ${serverMessage}` : ''}`);
    this.name = 'ApiError';
  }
}

/** The server could not be reached at all. */
export class ApiConnectionError extends Error {
  constructor(
    public readonly url: string,
    public readonly reason: string,
  ) {
    super(`Could not reach the Recurrsive server at ${url}: ${reason}`);
    this.name = 'ApiConnectionError';
  }
}

/**
 * Turn an API failure into a one-line, user-facing explanation with the HTTP
 * status, the server's message and what to do about it.
 */
export function describeApiError(err: unknown): string {
  if (err instanceof ApiConnectionError) {
    if (err.reason.startsWith('no complete answer')) return `${err.message}. It is reachable but slow, or busy; try again.`;
    return `${err.message}. Is the server running? Set RECURRSIVE_API_URL or use \`recurrsive login --server <url>\`.`;
  }
  if (err instanceof ApiError) {
    const msg = (err.serverMessage || err.serverError || 'no details').replace(/\.+$/, '');
    if (err.serverCode === 'PROJECT_REQUIRED') {
      return `${msg}. Name it with --project <slug> or RECURRSIVE_PROJECT (\`recurrsive projects list\` lists them).`;
    }
    switch (err.status) {
      case 401:
        return `Not authenticated (HTTP 401): ${msg}. Run \`recurrsive login\` or set RECURRSIVE_API_KEY.`;
      case 403:
        return `Permission denied (HTTP 403): ${msg}.`;
      case 404:
        return `Not found (HTTP 404): ${msg}.`;
      default:
        return `Server returned HTTP ${err.status}: ${msg}.`;
    }
  }
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** Options for an API request. */
export interface ApiOptions {
  /** HTTP method (default GET). */
  method?: string;
  /** Request body; objects are JSON-encoded, strings are sent as-is. */
  body?: unknown;
  /** Extra headers. */
  headers?: Record<string, string>;
  /** Send credentials (default true). */
  auth?: boolean;
  /** Explicit bearer token (used instead of the resolved credentials). */
  token?: string;
  /** Server base URL override. */
  server?: string;
  /** How long to wait for the whole answer, in milliseconds (default `REQUEST_TIMEOUT_MS`). */
  timeoutMs?: number;
}

/** A request the server has not answered in full after this long is abandoned (the MCP client waits as long). */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Why a request got no answer: the wait ran out, or the connection failed for the reason the runtime gives. */
function whyUnanswered(err: unknown, timeoutMs: number): string {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    const seconds = timeoutMs / 1000;
    return `no complete answer within ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error ? err.cause.message : err.message;
}

/** A raw API response. */
export interface ApiResponse {
  status: number;
  contentType: string;
  /** Parsed JSON body, raw text for non-JSON bodies, `undefined` when empty. */
  body: unknown;
}

/** The path with the project the command names (--project / RECURRSIVE_PROJECT): a server with several refuses a request that names none. */
function withProject(path: string): string {
  const project = process.env['RECURRSIVE_PROJECT']?.trim();
  if (!project || !path.startsWith('/api/v1/') || /[?&]project=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`;
}

/** The headers and body of a request: named so sessions and audit entries say which client made them. */
function requestInit(base: string, options: ApiOptions): { headers: Record<string, string>; body?: string } {
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': `recurrsive-cli/${VERSION}`, ...(options.headers ?? {}) };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  else if (options.auth !== false) Object.assign(headers, resolveAuth(base).headers);
  if (options.body === undefined) return { headers };
  headers['Content-Type'] = 'application/json';
  return { headers, body: typeof options.body === 'string' ? options.body : JSON.stringify(options.body) };
}

/** A body as JSON when it is JSON, as text otherwise, `undefined` when empty. */
function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text; // not JSON: the text is the answer (a proxy's error page, a plain message)
  }
}

/** The error a refused request throws, with what the server said about it. */
function refusal(res: Response, method: string, url: string, parsed: unknown): ApiError {
  const field = (name: string): string | undefined => {
    if (!parsed || typeof parsed !== 'object' || !(name in parsed)) return undefined;
    const value: unknown = Reflect.get(parsed, name);
    return typeof value === 'string' ? value : undefined;
  };
  const message = typeof parsed === 'string' ? parsed.slice(0, 500) : field('message') ?? '';
  return new ApiError(res.status, method, url, message, field('error') ?? (res.statusText || undefined), field('code'));
}

/** Perform a request and return the raw (not unwrapped) response. Throws on non-2xx. */
export async function apiFetch(path: string, options: ApiOptions = {}): Promise<ApiResponse> {
  const base = resolveServerUrl(options.server);
  const url = `${base}${withProject(path)}`;
  const method = (options.method ?? 'GET').toUpperCase();
  const { headers, body } = requestInit(base, options);

  // The wait covers the whole answer, body included: a server that sends headers and then stalls is not an answer
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { method, headers, signal: AbortSignal.timeout(timeoutMs), ...(body !== undefined ? { body } : {}) });
    text = res.status === 204 ? '' : await res.text();
  } catch (err) {
    throw new ApiConnectionError(base, whyUnanswered(err, timeoutMs));
  }

  const parsed = parseBody(text);
  if (!res.ok) throw refusal(res, method, url, parsed);
  return { status: res.status, contentType: (res.headers?.get?.('content-type') ?? '').toLowerCase(), body: parsed };
}

/** Return `body.data` for `{ data }` envelopes, otherwise the body itself. */
export function unwrapEnvelope<T>(body: unknown): T {
  if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in body) {
    return (body as { data: T }).data;
  }
  return body as T;
}

/**
 * Perform a request and return the unwrapped `data`.
 *
 * @throws {ApiError} on a non-2xx status (with the server's message).
 * @throws {ApiConnectionError} when the server cannot be reached.
 */
export async function apiRequest<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const res = await apiFetch(path, options);
  return unwrapEnvelope<T>(res.body);
}

/** GET → unwrapped `data`. */
export function apiGet<T = unknown>(path: string, options: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'GET' });
}

/** GET → `{ data, meta }` where `meta` holds the envelope's other fields (`total`, …). */
export async function apiGetEnvelope<T = unknown>(
  path: string,
  options: Omit<ApiOptions, 'method' | 'body'> = {},
): Promise<{ data: T; meta: Record<string, unknown> }> {
  const res = await apiFetch(path, { ...options, method: 'GET' });
  const body = res.body;
  if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in body) {
    const { data, ...meta } = body as Record<string, unknown>;
    return { data: data as T, meta };
  }
  return { data: body as T, meta: {} };
}

/** GET → raw body text (for downloads such as CSV or Markdown exports). */
export async function apiGetText(path: string, options: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<string> {
  const res = await apiFetch(path, { ...options, method: 'GET', headers: { Accept: '*/*', ...(options.headers ?? {}) } });
  if (res.body === undefined) return '';
  return typeof res.body === 'string' ? res.body : JSON.stringify(res.body, null, 2);
}

/** POST → unwrapped `data`. */
export function apiPost<T = unknown>(path: string, body?: unknown, options: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'POST', body: body ?? {} });
}

/** PATCH → unwrapped `data`. */
export function apiPatch<T = unknown>(path: string, body?: unknown, options: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'PATCH', body: body ?? {} });
}

/** DELETE → unwrapped `data` (`undefined` for 204 responses). */
export function apiDelete<T = unknown>(path: string, options: Omit<ApiOptions, 'method' | 'body'> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, method: 'DELETE' });
}
