/**
 * The Recurrsive server's API, as the tools ask it: over the connection the
 * work under way runs through (`connection.ts`). In the process of an MCP
 * server that is what its environment says:
 * - `RECURRSIVE_API_URL`   — server base URL (default `http://localhost:3000`)
 * - `RECURRSIVE_API_KEY`   — API key, sent as `X-API-Key` (preferred)
 * - `RECURRSIVE_API_TOKEN` — session token, sent as `Authorization: Bearer`
 * - `RECURRSIVE_PROJECT`   — project id or slug to read when a tool is not told one
 *
 * Responses use a `{ data: ... }` envelope (lists also carry `total`);
 * the helpers return the unwrapped `data`. Failures become an
 * {@link ApiError} (the server answered with an error) or an
 * {@link ApiConnectionError} (it could not be reached), and
 * {@link describeApiError} turns either into a message that says what to do.
 */

import { connection, REQUEST_TIMEOUT_MS, type Connection } from './connection.js';
import { errorResult, type ErrorResult } from './tools/result.js';

/** Whose rights the requests have. */
type Asker = Connection['as'];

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
  const { address, project, send } = connection();
  const method = (options.method ?? 'GET').toUpperCase();
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const headers = { Accept: 'application/json', ...(options.headers ?? {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  // Which project is asked about: a server with several refuses a request that names none
  const scoped = project && path.startsWith('/api/v1/') && !/[?&]project=/.test(path)
    ? `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`
    : path;

  const answer = await send({ method, path: scoped, headers, ...(body === undefined ? {} : { body }) }).catch((err: unknown) => {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : undefined;
    throw new ApiConnectionError(address, timedOut ? `no complete answer within ${REQUEST_TIMEOUT_MS / 1000} s` : cause ?? (err instanceof Error ? err.message : String(err)));
  });

  let parsed: unknown = undefined;
  if (answer.text) {
    try {
      parsed = JSON.parse(answer.text);
    } catch {
      parsed = answer.text;
    }
  }
  if (answer.status < 200 || answer.status > 299) {
    const { message, code } = errorFields(parsed);
    throw new ApiError(answer.status, method, path, message || answer.statusText, code);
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

/** What to do about a refusal, for an agent whose process holds the key and for a person signed in. */
const REMEDY = {
  reach: (as: Asker): string => (as === 'person' ? '' : ' Start the server, or set RECURRSIVE_API_URL in the MCP server\'s environment to the server\'s address.'),
  name: (as: Asker): string => `Pass \`project\`, an id or slug from list_projects${as === 'person' ? '' : ' (or set RECURRSIVE_PROJECT in the MCP server\'s environment to one)'}.`,
  analyze: (as: Asker): string =>
    'Run an analysis on the server first: start_analysis asks for one (or the dashboard\'s Analyze button does), then try ' +
    `again once get_analysis_status says it is complete.${as === 'person' ? '' : ' The analyze_project tool analyzes in this MCP process only and does not change the server.'}`,
  signIn(as: Asker): string {
    if (as === 'person') return 'The session is over: sign in again.';
    if (as === 'none') {
      return 'No credentials are configured. Set RECURRSIVE_API_KEY in the MCP server\'s environment to an API key ' +
        '(in the dashboard: Your account, in the menu at the top right → API keys), or RECURRSIVE_API_TOKEN to a session token.';
    }
    return `The server rejected the credentials in ${as} (revoked, expired, or issued by another server?). ` +
      'Create a new API key under Your account → API keys and set RECURRSIVE_API_KEY to it.';
  },
  permit: (as: Asker): string => (as === 'person'
    ? 'The role of whoever asks may not do this; an admin can give another under Settings → Users.'
    : `The credentials in ${as} belong to a role that may not do this. Use the credentials of a user with that role ` +
      '(an API key acts as the person who created it, never above their current role).'),
};

/** What a refusal means, and what to do about it. */
function describeRefusal(error: ApiError, { address, project, as }: Connection): string {
  const said = error.serverMessage ? `: ${error.serverMessage.replace(/\.+$/, '')}` : '';
  const server = `The Recurrsive server at ${address}`;
  if (error.serverCode === 'UNKNOWN_PROJECT') return `${server} has no project "${project ?? ''}". ${REMEDY.name(as)}`;
  if (error.serverCode === 'PROJECT_REQUIRED') return `${server} has several projects and none is named. ${REMEDY.name(as)} ${error.serverMessage}`;
  if (error.serverCode === 'NO_ANALYSIS') return `${server} has no analysis ${project ? `of "${project}" ` : ''}yet (HTTP 404 NO_ANALYSIS). ${REMEDY.analyze(as)}`;
  if (error.status === 401) return `${server} requires authentication (HTTP 401${said}). ${REMEDY.signIn(as)}`;
  if (error.status === 403) return `Permission denied (HTTP 403${said}). ${REMEDY.permit(as)}`;
  if (error.status === 404) return `Not found (HTTP 404${said}).`;
  if (error.status >= 500) return `The server failed (HTTP ${error.status}${said}). Check the server's logs.`;
  return `The server refused the request (HTTP ${error.status}${said}).`;
}

/**
 * Explain an API failure in one paragraph: what failed, what the server said
 * and what to do about it.
 *
 * @param error - The caught error.
 * @param context - What was attempted, e.g. "list webhooks".
 */
export function describeApiError(error: unknown, context: string): string {
  const its = connection();
  const why = error instanceof ApiConnectionError ? `The Recurrsive server at ${error.baseUrl} could not be reached (${error.reason}).${REMEDY.reach(its.as)}`
    : error instanceof ApiError ? describeRefusal(error, its)
      : error instanceof Error ? error.message : String(error);
  return `Error: could not ${context}. ${why}`;
}

/**
 * A failure as a tool's answer.
 *
 * @param error - The caught error.
 * @param context - What was attempted, e.g. "list webhooks".
 */
export const apiErrorResult = (error: unknown, context: string): ErrorResult => errorResult(describeApiError(error, context));

/**
 * The error a resource read fails with (MCP resources have no error result;
 * the client receives the message as the request's error).
 */
export function apiResourceError(error: unknown, uri: string): Error {
  return new Error(describeApiError(error, `read ${uri}`));
}
