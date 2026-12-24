/**
 * @module @recurrsive/mcp/api
 *
 * HTTP client for the Recurrsive server API, used by the tools and resources
 * that read or change server data (everything that does not run the engine
 * locally).
 *
 * Configuration (environment of the MCP server process):
 * - `RECURRSIVE_API_URL`   — server base URL (default `http://localhost:3000`)
 * - `RECURRSIVE_API_KEY`   — API key, sent as `X-API-Key` (preferred)
 * - `RECURRSIVE_API_TOKEN` — session token, sent as `Authorization: Bearer`
 * - `RECURRSIVE_PROJECT`   — project id or slug to read (required once the server has several projects)
 *
 * Every request names its client (`User-Agent: recurrsive-mcp/<version>`), so
 * the server's audit log and the dashboard's session list say where it came
 * from. Responses use a `{ data: ... }` envelope (lists also carry `total`);
 * the helpers return the unwrapped `data`. Failures become an
 * {@link ApiError} (the server answered with an error) or an
 * {@link ApiConnectionError} (it could not be reached), and
 * {@link describeApiError} turns either into a message that says what to do.
 *
 * @packageDocumentation
 */

import { VERSION } from '@recurrsive/core';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Server URL used when `RECURRSIVE_API_URL` is not set. */
export const DEFAULT_API_URL = 'http://localhost:3000';

/** A request that has not answered after this long is abandoned. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Server base URL from `RECURRSIVE_API_URL` (no trailing slash). */
export function getBaseUrl(): string {
  const configured = process.env['RECURRSIVE_API_URL']?.trim();
  return (configured || DEFAULT_API_URL).replace(/\/+$/, '');
}

/** Which environment variable the request's credentials came from. */
export type CredentialSource = 'RECURRSIVE_API_KEY' | 'RECURRSIVE_API_TOKEN' | 'none';

/** Authentication headers from the environment (an API key wins over a token). */
export function getAuth(): { headers: Record<string, string>; source: CredentialSource } {
  const apiKey = process.env['RECURRSIVE_API_KEY']?.trim();
  if (apiKey) return { headers: { 'X-API-Key': apiKey }, source: 'RECURRSIVE_API_KEY' };
  const token = process.env['RECURRSIVE_API_TOKEN']?.trim();
  if (token) return { headers: { Authorization: `Bearer ${token}` }, source: 'RECURRSIVE_API_TOKEN' };
  return { headers: {}, source: 'none' };
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** The server answered with a non-2xx status. */
export class ApiError extends Error {
  constructor(
    /** HTTP status code. */
    public readonly status: number,
    /** HTTP method of the request. */
    public readonly method: string,
    /** Request path (without the base URL). */
    public readonly path: string,
    /** The server's `message` (or the start of a non-JSON body). */
    public readonly serverMessage: string,
    /** The server's `code`, e.g. `NO_ANALYSIS`. */
    public readonly serverCode?: string,
  ) {
    super(`${method} ${path} → HTTP ${status}${serverCode ? ` ${serverCode}` : ''}${serverMessage ? `: ${serverMessage}` : ''}`);
    this.name = 'ApiError';
  }
}

/** The server could not be reached (connection refused, DNS, timeout). */
export class ApiConnectionError extends Error {
  constructor(
    /** Base URL that was tried. */
    public readonly baseUrl: string,
    /** Why the request did not complete. */
    public readonly reason: string,
  ) {
    super(`Could not reach the Recurrsive server at ${baseUrl}: ${reason}`);
    this.name = 'ApiConnectionError';
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** Options for {@link apiFetch}. */
export interface ApiRequestOptions {
  /** HTTP method (default GET). */
  method?: string;
  /** Request body; encoded as JSON. */
  body?: unknown;
  /** Extra headers. */
  headers?: Record<string, string>;
}

function errorFields(body: unknown): { message: string; code?: string } {
  if (typeof body === 'string') return { message: body.slice(0, 500) };
  if (!body || typeof body !== 'object') return { message: '' };
  const record: Record<string, unknown> = { ...body };
  const message = typeof record['message'] === 'string' ? record['message']
    : typeof record['error'] === 'string' ? record['error'] : '';
  const code = typeof record['code'] === 'string' ? record['code'] : undefined;
  return code ? { message, code } : { message };
}

/**
 * Make a request and return the parsed body (not unwrapped): JSON when the
 * body is JSON, the raw text otherwise, `undefined` when empty.
 *
 * @throws {ApiError} when the server answers with a non-2xx status.
 * @throws {ApiConnectionError} when the server cannot be reached in time.
 */
export async function apiFetch(path: string, options: ApiRequestOptions = {}): Promise<unknown> {
  const baseUrl = getBaseUrl();
  const method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': `recurrsive-mcp/${VERSION}`,
    ...getAuth().headers,
    ...(options.headers ?? {}),
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['Content-Type'] = 'application/json';
  }

  const connectionError = (err: unknown): ApiConnectionError => {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : undefined;
    const reason = timedOut
      ? `no complete answer within ${REQUEST_TIMEOUT_MS / 1000} s`
      : cause ?? (err instanceof Error ? err.message : String(err));
    return new ApiConnectionError(baseUrl, reason);
  };

  let response: Response;
  let text: string;
  try {
    // RECURRSIVE_PROJECT: which project the server reads (a server with several refuses a request that names none)
    const project = process.env['RECURRSIVE_PROJECT']?.trim();
    const scoped = project && path.startsWith('/api/v1/') && !/[?&]project=/.test(path)
      ? `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`
      : path;
    response = await fetch(`${baseUrl}${scoped}`, {
      method,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...(body !== undefined ? { body } : {}),
    });
    text = response.status === 204 ? '' : await response.text();
  } catch (err) {
    throw connectionError(err);
  }

  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!response.ok) {
    const { message, code } = errorFields(parsed);
    throw new ApiError(response.status, method, path, message || response.statusText, code);
  }
  return parsed;
}

function isEnvelope(body: unknown): body is { data: unknown } & Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body) && 'data' in body;
}

/** The `data` of a `{ data }` envelope, or the body itself. */
export function unwrap<T>(body: unknown): T {
  return (isEnvelope(body) ? body.data : body) as T;
}

/** GET → unwrapped `data`. */
export async function apiGet<T>(path: string): Promise<T> {
  return unwrap<T>(await apiFetch(path));
}

/** GET → `{ data, meta }`, where `meta` holds the envelope's other fields (`total`, …). */
export async function apiGetEnvelope<T>(path: string): Promise<{ data: T; meta: Record<string, unknown> }> {
  const body = await apiFetch(path);
  if (!isEnvelope(body)) return { data: body as T, meta: {} };
  const { data, ...meta } = body;
  return { data: data as T, meta };
}

/** GET a list → its items and the server's `total`. */
export async function apiGetList<T>(path: string): Promise<{ items: T[]; total: number }> {
  const { data, meta } = await apiGetEnvelope<unknown>(path);
  if (!Array.isArray(data)) {
    throw new Error(`GET ${path}: the server did not answer with a list (expected { data: [...], total })`);
  }
  const items = data as T[];
  return { items, total: typeof meta['total'] === 'number' ? meta['total'] : items.length };
}

/** GET → the body as text (reports, exports). */
export async function apiGetText(path: string): Promise<string> {
  const body = await apiFetch(path, { headers: { Accept: '*/*' } });
  if (body === undefined) return '';
  return typeof body === 'string' ? body : JSON.stringify(body, null, 2);
}

/** POST → unwrapped `data` (or the body when it is not enveloped). */
export async function apiPost<T>(path: string, body: unknown = {}): Promise<T> {
  return unwrap<T>(await apiFetch(path, { method: 'POST', body }));
}

/** PATCH → unwrapped `data`. */
export async function apiPatch<T>(path: string, body: unknown = {}): Promise<T> {
  return unwrap<T>(await apiFetch(path, { method: 'PATCH', body }));
}

/** DELETE → unwrapped `data` (`undefined` for 204). */
export async function apiDelete<T>(path: string): Promise<T> {
  return unwrap<T>(await apiFetch(path, { method: 'DELETE' }));
}

// ---------------------------------------------------------------------------
// Error presentation
// ---------------------------------------------------------------------------

/** What to say when the server has nothing analyzed yet. */
const RUN_AN_ANALYSIS =
  'Run an analysis on the server first: start_analysis asks for one of the project RECURRSIVE_PROJECT names (or the ' +
  'dashboard\'s Analyze button does), then try again once get_analysis_status says it is complete. The analyze_project ' +
  'tool analyzes in this MCP process only and does not change the server.';

/**
 * Explain an API failure in one paragraph: what failed, what the server said
 * and what to do about it.
 *
 * @param error - The caught error.
 * @param context - What was attempted, e.g. "list webhooks".
 */
export function describeApiError(error: unknown, context: string): string {
  const baseUrl = getBaseUrl();
  if (error instanceof ApiConnectionError) {
    return `Error: could not ${context}. The Recurrsive server at ${error.baseUrl} could not be reached (${error.reason}). ` +
      'Start the server, or set RECURRSIVE_API_URL in the MCP server\'s environment to the server\'s address.';
  }
  if (error instanceof ApiError) {
    const said = error.serverMessage ? `: ${error.serverMessage.replace(/\.+$/, '')}` : '';
    if (error.status === 404 && error.serverCode === 'UNKNOWN_PROJECT') {
      return `Error: could not ${context}. The Recurrsive server at ${baseUrl} has no project "${process.env['RECURRSIVE_PROJECT'] ?? ''}". Set RECURRSIVE_PROJECT to a project id or slug from list_projects.`;
    }
    if (error.status === 400 && error.serverCode === 'PROJECT_REQUIRED') {
      return `Error: could not ${context}. The Recurrsive server at ${baseUrl} has several projects and none is named: set RECURRSIVE_PROJECT in the MCP server's environment to one of their slugs (list_projects lists them). ${error.serverMessage}`;
    }
    if (error.status === 404 && error.serverCode === 'NO_ANALYSIS') {
      return `Error: could not ${context}. The Recurrsive server at ${baseUrl} has no analysis yet (HTTP 404 NO_ANALYSIS). ${RUN_AN_ANALYSIS}`;
    }
    switch (error.status) {
      case 401: {
        const source = getAuth().source;
        const how = source === 'none'
          ? 'No credentials are configured. Set RECURRSIVE_API_KEY in the MCP server\'s environment to an API key ' +
            '(in the dashboard: Your account, in the menu at the top right → API keys), or RECURRSIVE_API_TOKEN to a session token.'
          : `The server rejected the credentials in ${source} (revoked, expired, or issued by another server?). ` +
            'Create a new API key under Your account → API keys and set RECURRSIVE_API_KEY to it.';
        return `Error: could not ${context}. The Recurrsive server at ${baseUrl} requires authentication (HTTP 401${said}). ${how}`;
      }
      case 403:
        return `Error: could not ${context}. Permission denied (HTTP 403${said}). ` +
          `The credentials in ${getAuth().source} belong to a role that may not do this. Use the credentials of a user with that role ` +
          '(an API key acts as the person who created it, never above their current role).';
      case 404:
        return `Error: could not ${context}. Not found (HTTP 404${said}).`;
      default:
        if (error.status >= 500) {
          return `Error: could not ${context}. The server failed (HTTP ${error.status}${said}). Check the server's logs.`;
        }
        return `Error: could not ${context}. The server refused the request (HTTP ${error.status}${said}).`;
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  return `Error: could not ${context}. ${message}`;
}

/** An MCP tool result carrying an error message. */
export interface ToolErrorResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError: true;
}

/**
 * Format an API failure as an MCP tool error result.
 *
 * @param error - The caught error.
 * @param context - What was attempted, e.g. "list webhooks".
 */
export function apiErrorResult(error: unknown, context: string): ToolErrorResult {
  return { content: [{ type: 'text' as const, text: describeApiError(error, context) }], isError: true };
}

/**
 * The error a resource read fails with (MCP resources have no error result;
 * the client receives the message as the request's error).
 */
export function apiResourceError(error: unknown, uri: string): Error {
  return new Error(describeApiError(error, `read ${uri}`));
}
