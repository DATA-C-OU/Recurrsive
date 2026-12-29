/**
 * @module cli/config
 *
 * How the command line asks the server: `client`, under the name
 * its requests carry, and what a refusal means to somebody at a terminal.
 *
 * @packageDocumentation
 */

import { ApiConnectionError, ApiError, apiOver, connectionFrom, plainRequest as plain, projectHere as here, streamFrom, type Asker } from '#client';
import { dim } from './output/terminal.js';
import { PRODUCT } from '#core';

export { ApiConnectionError, ApiError, keepLogin, namedProject, resolveAuth, resolveServerUrl, savedLogin, sourceSaid, userConfigPath, type Login } from '#client';

const PROGRAM = `${PRODUCT.id}-cli`;

/** What a question may say for itself: another server, a token (null for none), another wait. */
export type ApiOptions = Pick<Asker, 'server' | 'token' | 'timeoutMs'>;

const asker = (options: ApiOptions = {}): Asker => ({
  program: PROGRAM,
  ...options,
  // Said on stderr, since the answer that follows is about it
  onProject: ({ name }) => { process.stderr.write(dim(`  Project: ${name}, the repository you are in\n`)); },
});

export const { apiGet, apiGetEnvelope, apiGetText, apiPost, apiPatch, apiDelete } = apiOver<ApiOptions>((options) => connectionFrom(asker(options)));

/** Asks for an answer that is told as it is made. */
export const apiStream = <T>(path: string, body: object, onEvent: (event: T) => void): Promise<void> => streamFrom(asker(), path, body, onEvent);

/** The project of the repository the command runs in; undefined when the server has none of it. */
export const projectHere = (server: string): Promise<string | undefined> => here(asker({ server }));

/** A request with no credentials to an address the server gave. */
export const plainRequest = <T>(address: string, body?: URLSearchParams | object): Promise<T> => plain<T>(PROGRAM, address, body);

/**
 * Turn an API failure into a one-line, user-facing explanation with the HTTP
 * status, the server's message and what to do about it.
 */
export function describeApiError(err: unknown): string {
  if (err instanceof ApiConnectionError) {
    if (err.slow) return `${err.message}. It is reachable but slow, or busy; try again.`;
    return `${err.message}. Is the server running? Set ${PRODUCT.setting('API_URL')}, or sign in with \`${PRODUCT.command} login <address>\`.`;
  }
  if (err instanceof ApiError) {
    const msg = (err.serverMessage || err.serverError || 'no details').replace(/\.+$/, '');
    if (err.serverCode === 'PROJECT_REQUIRED') {
      return `${msg}. Name it with --project <slug> or ${PRODUCT.setting('PROJECT')} (\`${PRODUCT.command} projects list\` lists them).`;
    }
    switch (err.status) {
      case 401:
        return `Not authenticated (HTTP 401): ${msg}. Run \`${PRODUCT.command} login\` or set ${PRODUCT.setting('API_KEY')}.`;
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
