/**
 * @module API Client
 *
 * Every dashboard call to the Recurrsive API goes through `apiFetch`.
 *
 * - Requests go to the same-origin proxy (`/api/v1/*`), which attaches the
 *   HttpOnly session cookie upstream as a Bearer token. Browser code never
 *   sees the token.
 * - Responses use the server's `{ data: ... }` envelope; `apiFetch` returns
 *   `data`, `apiFetchPage` returns the whole envelope (list endpoints add
 *   `total`, `limit`, `offset`, ...), `apiFetchBody` returns a body that has
 *   no envelope.
 * - Non-2xx responses throw `ApiError` carrying the server's own message.
 *   Nothing here substitutes defaults for failed calls.
 */

import { withProject } from '../project-selection';
import { isPublicPage } from '../public-pages';
import { gotNoAnswer, noAnswer, NOT_ANSWERING } from '@/lib/server-away';

/** Error raised for any failed API call. `message` is the server's message when it sent one. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly path: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The `code` of an error that is no answer of the server's: it is away, or the network is (`lib/server-away.ts`). */
const NO_ANSWER = 'NO_ANSWER';

/** Whether a request failed because nobody answered it: it is read again by itself once somebody does. */
export const isNoAnswer = (err: unknown): boolean => err instanceof ApiError && err.code === NO_ANSWER;

/** Nobody answered: the page is told once, and the caller gets what a person can read. */
function unanswered(status: number, path: string): ApiError {
  noAnswer();
  return new ApiError(status, NOT_ANSWERING, path, NO_ANSWER);
}

/** Human-readable message for any thrown value (used by error states). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON-serialized request body. */
  body?: unknown;
  signal?: AbortSignal;
  /**
   * Sign out and go to /login when the server answers 401 (default true).
   * Disable for endpoints that use 401 for a wrong password.
   */
  signOutOn401?: boolean;
}

let redirectingToLogin = false;

/** Session ended server-side (expired or revoked): clear the cookie and go to /login once. */
async function handleUnauthorized(): Promise<void> {
  if (typeof window === 'undefined' || redirectingToLogin) return;
  const path = window.location.pathname;
  if (isPublicPage(path)) return;
  redirectingToLogin = true;
  try {
    await fetch('/api/auth/logout', { method: 'POST', signal: AbortSignal.timeout(45_000) });
  } catch {
    // The redirect below still happens; the proxy will gate pages on the next request.
  }
  const redirect = encodeURIComponent(`${path}${window.location.search}`);
  // A full load, not a client navigation: nothing of the expired session stays in memory
  window.location.replace(new URL(`/login?redirect=${redirect}`, window.location.origin).href);
}

async function parseError(res: Response, path: string): Promise<ApiError> {
  let message = `${res.status} ${res.statusText || 'Request failed'}`;
  let code: string | undefined;
  try {
    const text = await res.text();
    if (text) {
      try {
        const body = JSON.parse(text) as { message?: unknown; error?: unknown; code?: unknown };
        if (typeof body.code === 'string') code = body.code;
        else if (typeof body.error === 'string') code = body.error;
        if (typeof body.message === 'string' && body.message) message = body.message;
        else if (typeof body.error === 'string' && body.error) message = body.error;
      } catch {
        message = text.slice(0, 300);
      }
    }
  } catch {
    // keep the status-line message
  }
  return new ApiError(res.status, message, path, code);
}

/** Perform a request and return the answer once it is a success; any other is thrown as what the server said. */
async function answered(path: string, { method = 'GET', body, signal, signOutOn401 = true }: RequestOptions, accept: string): Promise<Response> {
  const headers: Record<string, string> = { accept };
  if (body !== undefined) headers['content-type'] = 'application/json';

  const url = withProject(path);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      cache: 'no-store',
      credentials: 'same-origin',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw unanswered(0, path);
  }

  if (!res.ok) {
    if (gotNoAnswer(res)) throw unanswered(res.status, path);
    const error = await parseError(res, path);
    if (res.status === 401 && signOutOn401) void handleUnauthorized();
    throw error;
  }
  return res;
}

/** Perform a request and return the parsed JSON body (`null` for 204/empty). */
export async function apiRequest(path: string, options: RequestOptions = {}): Promise<unknown> {
  const res = await answered(path, options, 'application/json');
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(res.status, 'The server returned a response that is not JSON.', path);
  }
}

/**
 * Request an answer that is told as it is made (`text/event-stream`):
 * `onEvent` hears each event the moment it arrives. Rejects when the
 * connection breaks before the end.
 */
export async function apiStream<T>(path: string, options: RequestOptions, onEvent: (event: T) => void): Promise<void> {
  const res = await answered(path, options, 'text/event-stream');
  const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) throw new ApiError(res.status, 'The server sent nothing.', path);
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const events = (rest + value).split('\n\n');
      rest = events.pop() ?? '';
      for (const event of events) if (event.startsWith('data: ')) onEvent(JSON.parse(event.slice(6)) as T);
    }
  } catch (err) {
    throw new ApiError(0, `The connection broke: ${errorMessage(err)}`, path);
  }
}

function hasData(body: unknown): body is { data: unknown } {
  return typeof body === 'object' && body !== null && 'data' in body;
}

/** Request an enveloped endpoint and return its `data`. */
export async function apiFetch<T>(path: string, options?: RequestOptions): Promise<T> {
  const body = await apiRequest(path, options);
  if (!hasData(body)) {
    throw new ApiError(200, 'The server response is missing its "data" field.', path);
  }
  return body.data as T;
}

/** A list endpoint's full envelope. */
export interface Page<T> {
  data: T[];
  total: number;
  limit?: number;
  offset?: number;
  has_more?: boolean;
}

/** Request a list endpoint and return the whole envelope (`data` plus paging fields). */
export async function apiFetchPage<T>(path: string, options?: RequestOptions): Promise<Page<T>> {
  const body = await apiRequest(path, options);
  if (!hasData(body) || !Array.isArray(body.data)) {
    throw new ApiError(200, 'The server response is missing its "data" list.', path);
  }
  const page = body as Page<T>;
  return { ...page, total: typeof page.total === 'number' ? page.total : page.data.length };
}

/** Request an endpoint whose body is not enveloped (e.g. `POST /api/v1/analyze`, `GET /api/v1/health`). */
export async function apiFetchBody<T>(path: string, options?: RequestOptions): Promise<T> {
  return (await apiRequest(path, options)) as T;
}

/** Request an endpoint that answers 204 or an ignorable body (deletes, toggles). */
export async function apiSend(path: string, options: RequestOptions): Promise<void> {
  await apiRequest(path, options);
}

/** Build `?a=1&b=2` from defined values. */
export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/** Encode one path segment. */
export const seg = encodeURIComponent;
