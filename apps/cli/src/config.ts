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
 * 3. what `recurrsive login` saved — sent only to the server it was issued
 *    by, so pointing the CLI at another server never leaks it, and traded for
 *    the next before it ends: a person signs in once.
 *
 * Every server response uses a `{ data: ... }` envelope; the helpers return the
 * unwrapped `data` and turn non-2xx responses into {@link ApiError}s carrying
 * the HTTP status and the server's own error message.
 *
 * @packageDocumentation
 */

import { canonicalRepository, VERSION } from '@recurrsive/core';
import { repositoryAddress } from '@recurrsive/engine';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { dim } from './output/terminal.js';

/** Fallback server URL when nothing else is configured. */
export const DEFAULT_SERVER_URL = 'http://localhost:3000';

// ---------------------------------------------------------------------------
// User config file (~/.recurrsive/config)
// ---------------------------------------------------------------------------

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

/** Directory holding the user config (`RECURRSIVE_CONFIG_DIR` overrides `~/.recurrsive`). */
export function userConfigDir(): string {
  return process.env['RECURRSIVE_CONFIG_DIR'] ?? join(homedir(), '.recurrsive');
}

/** Path of the user config file. */
export function userConfigPath(): string {
  return join(userConfigDir(), 'config');
}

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
 * 0600): beside it first and then in its place, so that another command that
 * reads it meanwhile finds it whole.
 */
export function writeUserConfig(config: UserConfig): void {
  mkdirSync(userConfigDir(), { recursive: true, mode: 0o700 });
  const path = userConfigPath();
  const beside = `${path}.${process.pid}`;
  writeFileSync(beside, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(beside, path);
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

  const login = savedLogin();
  if (login?.server === normalizeServerUrl(serverUrl)) return { headers: { Authorization: `Bearer ${login.token}` }, source: 'login' };
  return { headers: {}, source: 'none' };
}

/** How long before its end a token is traded: a long answer still arrives within it. */
const TRADED_BEFORE_MS = 2 * 60_000;

/**
 * Trades what was saved for the next when it is about to end. One that the
 * server takes no more is sent as it is: the refusal says to sign in again.
 */
async function renewLogin(server: string): Promise<void> {
  const login = resolveAuth(server).source === 'login' ? savedLogin() : null;
  if (!login?.refresh || !login.clientId || (login.until ?? 0) - Date.now() > TRADED_BEFORE_MS) return;
  try {
    const next = await plainRequest<{ access_token: string; refresh_token: string; expires_in: number }>(`${login.server}/oauth/token`, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: login.refresh, client_id: login.clientId }));
    keepLogin({ ...login, token: next.access_token, refresh: next.refresh_token, until: Date.now() + next.expires_in * 1000 });
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
  }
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
    return `${err.message}. Is the server running? Set RECURRSIVE_API_URL, or sign in with \`recurrsive login <address>\`.`;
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

/** The list of projects: the one question that is about none. */
const PROJECTS = '/api/v1/projects';

/** The project the command names (--project, RECURRSIVE_PROJECT), or the one it was found to be about. */
export const namedProject = (): string | undefined => process.env['RECURRSIVE_PROJECT']?.trim() || undefined;

/**
 * The project of the repository the command runs in, by the address it comes
 * from: what is meant when several are there and nobody names one. Its branch
 * decides between projects of one repository. Said on stderr, since the
 * answer that follows is about it; undefined when it is none of them.
 */
export async function projectHere(server: string): Promise<string | undefined> {
  const here = await repositoryAddress(process.cwd());
  const wanted = here && canonicalRepository(here.address);
  if (!wanted) return undefined;
  // Which there are is asked for its own sake: what goes wrong here is not what the command was about
  const all = await apiGet<Array<{ slug: string; name: string; repository: string; branch?: string | null }>>(PROJECTS, { server }).catch(() => []);
  const its = all.filter((p) => canonicalRepository(p.repository) === wanted);
  const project = its.find((p) => p.branch && p.branch === here.branch) ?? its.find((p) => !p.branch) ?? its[0];
  if (!project) return undefined;
  process.stderr.write(dim(`  Project: ${project.name}, the repository you are in\n`));
  process.env['RECURRSIVE_PROJECT'] = project.slug;
  return project.slug;
}

/** The path with the project the command names: a server with several refuses a request that names none. */
function withProject(path: string): string {
  const project = namedProject();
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
  const message = typeof parsed === 'string' ? parsed.slice(0, 500) : field('message') ?? field('error_description') ?? '';
  return new ApiError(res.status, method, url, message, field('error') ?? (res.statusText || undefined), field('code'));
}

/** A request with no credentials to an address the server gave, and its answer as it is. Fields are sent as a form, anything else as JSON. */
export async function plainRequest<T>(address: string, body?: URLSearchParams | object): Promise<T> {
  const kind = body instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json';
  const { body: answer } = await sent(new URL(address).origin, address, body ? 'POST' : 'GET', {
    headers: { Accept: 'application/json', 'User-Agent': `recurrsive-cli/${VERSION}`, ...(body ? { 'Content-Type': kind } : {}) },
    ...(body ? { body: body instanceof URLSearchParams ? body.toString() : JSON.stringify(body) } : {}),
  }, REQUEST_TIMEOUT_MS);
  return answer as T;
}

/** Perform a request and return the raw (not unwrapped) response. Throws on non-2xx. */
export async function apiFetch(path: string, options: ApiOptions = {}): Promise<ApiResponse> {
  const base = resolveServerUrl(options.server);
  if (options.auth !== false && !options.token) await renewLogin(base);
  const send = () => sent(base, `${base}${withProject(path)}`, (options.method ?? 'GET').toUpperCase(), requestInit(base, options), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    return await send();
  } catch (err) {
    // Several projects and none named: the one of the repository the person is in
    if (err instanceof ApiError && err.serverCode === 'PROJECT_REQUIRED' && path !== PROJECTS && await projectHere(base)) return send();
    throw err;
  }
}

/**
 * Asks for an answer that is told as it is made, as events of a stream, and
 * hands each on. It takes as long as it takes, but a server that says
 * nothing for as long as a request may wait (it marks the time while it
 * works) is taken to be gone.
 */
export async function apiStream<T>(path: string, body: object, onEvent: (event: T) => void): Promise<void> {
  const base = resolveServerUrl();
  await renewLogin(base);
  const url = `${base}${path}`;
  const { headers, body: text } = requestInit(base, { body });
  const silent = new AbortController();
  const heard = (): NodeJS.Timeout => setTimeout(() => silent.abort(new DOMException('No answer in time', 'TimeoutError')), REQUEST_TIMEOUT_MS);
  let quiet = heard();
  try {
    const res = await fetch(url, { method: 'POST', headers: { ...headers, Accept: 'text/event-stream' }, signal: silent.signal, ...(text === undefined ? {} : { body: text }) });
    if (!res.ok || !res.body) throw refusal(res, 'POST', url, parseBody(await res.text()));
    let left = '';
    for await (const piece of res.body.pipeThrough(new TextDecoderStream())) {
      clearTimeout(quiet);
      quiet = heard();
      const lines = `${left}${piece}`.split('\n');
      left = lines.pop() ?? '';
      for (const line of lines) if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice('data: '.length)));
    }
  } catch (err) {
    throw err instanceof ApiError ? err : new ApiConnectionError(base, whyUnanswered(err, REQUEST_TIMEOUT_MS));
  } finally {
    clearTimeout(quiet);
  }
}

/** Sends a request and reads its answer whole: the wait covers the body too, since a server that sends headers and then stalls is not an answer. */
async function sent(base: string, url: string, method: string, { headers, body }: { headers: Record<string, string>; body?: string }, timeoutMs: number): Promise<ApiResponse> {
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
