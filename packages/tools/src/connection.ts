/**
 * How the tools reach a Recurrsive server, and as whom. An agent's process
 * reaches one over the network with the key in its environment; the server
 * itself reaches its own routes as the person who asks. The tools are the
 * same: they ask whatever connection the work they are part of runs through.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { VERSION } from '@recurrsive/core';

/** Server URL used when `RECURRSIVE_API_URL` is not set. */
export const DEFAULT_API_URL = 'http://localhost:3000';

/** A request that has not answered after this long is abandoned. */
export const REQUEST_TIMEOUT_MS = 30_000;

/** Which environment variable a request's credentials came from. */
export type CredentialSource = 'RECURRSIVE_API_KEY' | 'RECURRSIVE_API_TOKEN' | 'none';

/** One request to the server, its path with the project it is about. */
export interface ServerRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  /** JSON, already written. */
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
  /** The project asked about when a tool is not told one, by id or slug. */
  readonly project?: string;
  /** Whose rights the requests have: those of the key in the environment, or of the person who asks. */
  readonly as: CredentialSource | 'person';
  /** Asks the server; rejects when it could not be reached. */
  send(request: ServerRequest): Promise<ServerAnswer>;
}

const variable = (name: string): string | undefined => process.env[name]?.trim() || undefined;

/** Authentication headers from the environment (an API key wins over a token). */
function credentials(): { headers: Record<string, string>; source: CredentialSource } {
  const apiKey = variable('RECURRSIVE_API_KEY');
  if (apiKey) return { headers: { 'X-API-Key': apiKey }, source: 'RECURRSIVE_API_KEY' };
  const token = variable('RECURRSIVE_API_TOKEN');
  if (token) return { headers: { Authorization: `Bearer ${token}` }, source: 'RECURRSIVE_API_TOKEN' };
  return { headers: {}, source: 'none' };
}

/** The connection a process's environment describes: read each time, as it was before anything ran. */
function fromEnvironment(): Connection {
  const address = (variable('RECURRSIVE_API_URL') ?? DEFAULT_API_URL).replace(/\/+$/, '');
  const { headers, source } = credentials();
  const project = variable('RECURRSIVE_PROJECT');
  return {
    address,
    ...(project ? { project } : {}),
    as: source,
    async send(request) {
      const response = await fetch(`${address}${request.path}`, {
        method: request.method,
        // Named, so that the server's audit log and the list of sessions say where a request came from
        headers: { 'User-Agent': `recurrsive-mcp/${VERSION}`, ...headers, ...request.headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ...(request.body !== undefined ? { body: request.body } : {}),
      });
      return { status: response.status, statusText: response.statusText, text: response.status === 204 ? '' : await response.text() };
    },
  };
}

const current = new AsyncLocalStorage<Connection>();

/** The connection the work under way runs through: the one it was given, or the environment's. */
export const connection = (): Connection => current.getStore() ?? fromEnvironment();

/** Runs some work whose requests go through a connection. */
export const through = <T>(its: Connection, work: () => Promise<T>): Promise<T> => current.run(its, work);

/** Runs some work about another project than the connection's own; about its own when none is named. */
export const about = <T>(project: string | undefined, work: () => Promise<T>): Promise<T> => (project === undefined ? work() : current.run({ ...connection(), project }, work));
