/**
 * The server's API, as the tools ask it: over the connection the
 * work under way runs through (`connection.ts`). A failure is an
 * {@link ApiError} (the server answered with an error) or an
 * {@link ApiConnectionError} (it could not be reached), and
 * {@link describeApiError} turns either into a message that says what to do.
 */

import { ApiConnectionError, ApiError, apiOver, sourceSaid, type Connection } from '#client';
import { connection } from './connection.js';
import { errorResult, type ErrorResult } from './tools/result.js';
import { PRODUCT } from '#core';

export { ApiConnectionError, ApiError, unwrap } from '#client';

/** Whose rights the requests have. */
type Asker = Connection['as'];

export const { apiGet, apiGetEnvelope, apiGetList, apiGetText, apiPost, apiPatch, apiDelete } = apiOver(connection);

// ---------------------------------------------------------------------------
// Error presentation
// ---------------------------------------------------------------------------

/** What to do about a refusal, for an agent whose process holds the key and for a person signed in. */
const REMEDY = {
  reach: (as: Asker): string => (as === 'person' ? '' : ` Start the server, or say where it is: \`${PRODUCT.command} login <address of its dashboard>\`, or ${PRODUCT.setting('API_URL')} in the MCP server's environment.`),
  name: (as: Asker): string => `Pass \`project\`, an id or slug from list_projects${as === 'person' ? '' : ` (or set ${PRODUCT.setting('PROJECT')} in the MCP server's environment to one)`}.`,
  analyze: (as: Asker): string =>
    'Run an analysis on the server first: start_analysis asks for one (or the dashboard\'s Analyze button does), then try ' +
    `again once get_analysis_status says it is complete.${as === 'person' ? '' : ' The analyze_here tool analyzes in this MCP process only and does not change the server.'}`,
  signIn(as: Asker): string {
    if (as === 'person') return 'The session is over: sign in again.';
    if (as === 'none') {
      return `Nobody is signed in to it on this computer: the person runs \`${PRODUCT.command} login <address of its dashboard>\` in a terminal, once. ` +
        `Or set ${PRODUCT.setting('API_KEY')} in the MCP server's environment to an API key (in the dashboard: Your account, in the menu at the top right → API keys).`;
    }
    if (as === 'login') return `The sign-in kept on this computer is over: the person runs \`${PRODUCT.command} login\` in a terminal again.`;
    return `The server rejected the credentials in ${sourceSaid(as)} (revoked, expired, or issued by another server?). ` +
      `Create a new API key under Your account → API keys and set ${PRODUCT.setting('API_KEY')} to it.`;
  },
  permit: (as: Asker): string => (as === 'person' || as === 'login'
    ? 'The role of whoever asks may not do this; an admin can give another under Settings → Users.'
    : `The credentials in ${sourceSaid(as)} belong to a role that may not do this. Use the credentials of a user with that role ` +
      '(an API key acts as the person who created it, never above their current role).'),
};

/** What a refusal means, and what to do about it. */
function describeRefusal(error: ApiError, { address, project, as }: Connection): string {
  const said = error.serverMessage ? `: ${error.serverMessage.replace(/\.+$/, '')}` : '';
  const server = `The ${PRODUCT.name} server at ${address}`;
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
  const why = error instanceof ApiConnectionError ? `The ${PRODUCT.name} server at ${error.address} could not be reached (${error.reason}).${REMEDY.reach(its.as)}`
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
