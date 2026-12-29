/**
 * Asking a server, whatever carries the request: over the network
 * from a person's computer (`machine.ts`), or inside the server itself, for
 * what acts for a person there. Every answer is a `{ data: … }` envelope,
 * lists with their `total`; a refusal is an {@link ApiError} with the
 * server's own words, no answer an {@link ApiConnectionError}.
 */

import { PRODUCT } from '#core';

/** Which credentials a request has: a variable of the environment, what `login` kept, or none. */
export type AuthSource = 'key' | 'token' | 'login' | 'none';

/** Where credentials came from, as a message names it: a variable by its whole name. */
export const sourceSaid = (source: AuthSource): string =>
  (source === 'key' ? PRODUCT.setting('API_KEY') : source === 'token' ? PRODUCT.setting('API_TOKEN') : source);

/** One request to the server, its path with the project it is about. */
export interface ServerRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  /** Already written, as its `Content-Type` says. */
  body?: string;
}

/** What the server answered: its status, and the body as text (empty when there is none). */
export interface ServerAnswer {
  status: number;
  statusText: string;
  text: string;
}

export interface Connection {
  /** The server's address, as a message names it. */
  readonly address: string;
  /** The project asked about when a request names none, by id or slug. */
  readonly project?: string;
  /** Whose rights the requests have: those of the credentials on this computer, or of the person who asks. */
  readonly as: AuthSource | 'person';
  /** Asks the server; rejects when it could not be reached. */
  send(request: ServerRequest): Promise<ServerAnswer>;
  /** The project meant where nobody names one and the server has several; undefined when nothing here says. */
  here?(): Promise<string | undefined>;
}

/** A request the server has not answered in full after this long is abandoned. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** A non-2xx response from the server. */
export class ApiError extends Error {
  constructor(
    /** HTTP status code. */
    public readonly status: number,
    /** HTTP method of the request. */
    public readonly method: string,
    /** Full request URL. */
    public readonly url: string,
    /** The server's `message` (or the start of a body that is not JSON). */
    public readonly serverMessage: string,
    /** The server's `error` (a short name), when present. */
    public readonly serverError?: string,
    /** The server's `code` (for programs, e.g. `PROJECT_REQUIRED`), when present. */
    public readonly serverCode?: string,
  ) {
    super(`${method} ${url} → ${status}${serverError ? ` ${serverError}` : ''}${serverMessage ? `: ${serverMessage}` : ''}`);
    this.name = 'ApiError';
  }
}

/** The server could not be reached at all, or did not answer in time. */
export class ApiConnectionError extends Error {
  constructor(
    public readonly address: string,
    public readonly reason: string,
    /** It was reached, and said nothing for too long. */
    public readonly slow: boolean,
  ) {
    super(`Could not reach the ${PRODUCT.name} server at ${address}: ${reason}`);
    this.name = 'ApiConnectionError';
  }
}

/** Why a request got no answer: the wait ran out, or the connection failed for the reason the runtime gives. */
export function unanswered(address: string, err: unknown, timeoutMs = REQUEST_TIMEOUT_MS): ApiConnectionError {
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    const seconds = timeoutMs / 1000;
    return new ApiConnectionError(address, `no complete answer within ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`, true);
  }
  const why = !(err instanceof Error) ? String(err) : err.cause instanceof Error ? err.cause.message : err.message;
  return new ApiConnectionError(address, why, false);
}

/** A body as JSON when it is JSON, as text otherwise, `undefined` when empty. */
function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text; // not JSON: the text is the answer (a proxy's error page, a report, a plain message)
  }
}

/** The error a refused request is, with what the server said about it. */
export function refusal({ status, statusText, text }: ServerAnswer, method: string, url: string): ApiError {
  const parsed = parseBody(text);
  const field = (name: string): string | undefined => {
    if (!parsed || typeof parsed !== 'object' || !(name in parsed)) return undefined;
    const value: unknown = Reflect.get(parsed, name);
    return typeof value === 'string' ? value : undefined;
  };
  const message = typeof parsed === 'string' ? parsed.slice(0, 500) : field('message') ?? field('error_description') ?? '';
  return new ApiError(status, method, url, message, field('error') ?? (statusText || undefined), field('code'));
}

/** The list of projects: the one question that is about none. */
export const PROJECTS = '/api/v1/projects';

/** A path with the project it is about: a server with several refuses a request that names none. */
function withProject(path: string, project: string | undefined): string {
  if (!project || !path.startsWith('/api/v1/') || /[?&]project=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}project=${encodeURIComponent(project)}`;
}

/** What a request takes beside its path. */
export interface Asked {
  /** HTTP method (default GET). */
  method?: string;
  /** Sent as JSON; a form as a form. */
  body?: unknown;
  /** Extra headers. */
  headers?: Record<string, string>;
}

/**
 * Asks over a connection, and gives the parsed body as it is: JSON when it is
 * JSON, the text otherwise, `undefined` when empty. A question that names no
 * project where there are several is asked again of the one meant here.
 *
 * @throws {ApiError} when the server answers with a non-2xx status.
 * @throws {ApiConnectionError} when the server cannot be reached in time.
 */
export async function ask(its: Connection, path: string, asked: Asked = {}): Promise<unknown> {
  const method = (asked.method ?? 'GET').toUpperCase();
  const form = asked.body instanceof URLSearchParams;
  const body = asked.body === undefined ? undefined : form ? String(asked.body) : JSON.stringify(asked.body);
  const headers = { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }), ...(asked.headers ?? {}) };
  const answer = await its.send({ method, path: withProject(path, its.project), headers, ...(body === undefined ? {} : { body }) }).catch((err: unknown) => {
    throw err instanceof ApiConnectionError || err instanceof ApiError ? err : unanswered(its.address, err);
  });
  if (answer.status >= 200 && answer.status <= 299) return parseBody(answer.text);

  const refused = refusal(answer, method, `${its.address}${path}`);
  const project = refused.serverCode === 'PROJECT_REQUIRED' && path !== PROJECTS ? await its.here?.() : undefined;
  if (project === undefined) throw refused;
  const { here: _here, ...rest } = its;
  return ask({ ...rest, project }, path, asked);
}

function isEnvelope(body: unknown): body is { data: unknown } & Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body) && 'data' in body;
}

/** The `data` of a `{ data }` envelope, or the body itself. */
export function unwrap<T>(body: unknown): T {
  return (isEnvelope(body) ? body.data : body) as T;
}

/** The questions a program asks, by what is done and what comes back. `O` is what one of them may add. */
export interface Api<O> {
  /** GET → unwrapped `data`. */
  apiGet: <T = unknown>(path: string, options?: O) => Promise<T>;
  /** GET → `{ data, meta }`, where `meta` holds the envelope's other fields (`total`, …). */
  apiGetEnvelope: <T = unknown>(path: string, options?: O) => Promise<{ data: T; meta: Record<string, unknown> }>;
  /** GET a list → its items and the server's `total`. */
  apiGetList: <T = unknown>(path: string, options?: O) => Promise<{ items: T[]; total: number }>;
  /** GET → the body as text (reports, exports). */
  apiGetText: (path: string, options?: O) => Promise<string>;
  /** POST → unwrapped `data` (or the body when it is not enveloped). */
  apiPost: <T = unknown>(path: string, body?: unknown, options?: O) => Promise<T>;
  /** PATCH → unwrapped `data`. */
  apiPatch: <T = unknown>(path: string, body?: unknown, options?: O) => Promise<T>;
  /** DELETE → unwrapped `data` (`undefined` for 204). */
  apiDelete: <T = unknown>(path: string, options?: O) => Promise<T>;
}

/**
 * The questions of a program.
 *
 * @param connect - The connection a question goes through: asked each time, with what the question adds.
 */
export function apiOver<O = never>(connect: (options?: O) => Connection): Api<O> {
  const envelope = async <T>(path: string, options?: O): Promise<{ data: T; meta: Record<string, unknown> }> => {
    const body = await ask(connect(options), path);
    if (!isEnvelope(body)) return { data: body as T, meta: {} };
    const { data, ...meta } = body;
    return { data: data as T, meta };
  };
  return {
    apiGet: async (path, options) => unwrap(await ask(connect(options), path)),
    apiGetEnvelope: envelope,
    async apiGetList<T>(path: string, options?: O) {
      const { data, meta } = await envelope<T[]>(path, options);
      if (!Array.isArray(data)) throw new Error(`GET ${path}: the server did not answer with a list (expected { data: [...], total })`);
      return { items: data, total: typeof meta['total'] === 'number' ? meta['total'] : data.length };
    },
    async apiGetText(path, options) {
      const body = await ask(connect(options), path, { headers: { Accept: '*/*' } });
      if (body === undefined) return '';
      return typeof body === 'string' ? body : JSON.stringify(body, null, 2);
    },
    apiPost: async (path, body = {}, options) => unwrap(await ask(connect(options), path, { method: 'POST', body })),
    apiPatch: async (path, body = {}, options) => unwrap(await ask(connect(options), path, { method: 'PATCH', body })),
    apiDelete: async (path, options) => unwrap(await ask(connect(options), path, { method: 'DELETE' })),
  };
}
