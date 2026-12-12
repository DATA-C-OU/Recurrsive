/**
 * @module Audit sentences
 *
 * What a recorded request did, said as a sentence ("recorded a decision on
 * an opportunity"), from its method and the route it reached. A request the
 * table does not know is said by its method and path, never guessed.
 */

import type { AuditEvent } from '@/lib/api';

/** Names the server's records by what a person knows them as (a project by its name); the id when it does not know one. */
export interface Names {
  project: (id: string) => string;
}

type Says = string | ((id: string, names: Names) => string);

/** Method and route pattern (`:id` is one path segment) → what it did. */
const SENTENCES: ReadonlyArray<readonly [string, string, Says]> = [
  ['POST', '/api/v1/setup', 'set up the server'],
  ['POST', '/api/v1/auth/login', 'signed in'],
  ['POST', '/api/v1/hooks/github', 'sent a push'],
  ['POST', '/api/v1/auth/logout', 'signed out'],
  ['POST', '/api/v1/auth/refresh', 'renewed their session'],
  ['PUT', '/api/v1/auth/change-password', 'changed their password'],
  ['DELETE', '/api/v1/auth/sessions/:id', 'ended one of their sessions'],
  ['POST', '/api/v1/auth/sessions/revoke-others', 'ended their other sessions'],
  ['POST', '/api/v1/sso/exchange', 'signed in with single sign-on'],
  ['POST', '/api/v1/sso/callback/:id', (id) => `came back from the identity provider ${id}`],
  ['PUT', '/api/v1/sso/providers/:id', (id) => `saved the identity provider ${id}`],
  ['DELETE', '/api/v1/sso/providers/:id', (id) => `removed the identity provider ${id}`],
  ['DELETE', '/api/v1/sso/sessions/:id', 'ended a single sign-on session'],
  ['POST', '/api/v1/analyze', 'ran an analysis'],
  ['POST', '/api/v1/batch/analyze', 'ran an analysis of several projects'],
  ['POST', '/api/v1/projects', 'added a project'],
  ['PUT', '/api/v1/projects/:id', (id, n) => `changed the project ${n.project(id)}`],
  ['DELETE', '/api/v1/projects/:id', (id, n) => `deleted the project ${n.project(id)}`],
  ['PATCH', '/api/v1/opportunities/:id', 'recorded a decision on an opportunity'],
  ['PUT', '/api/v1/rules/:id', (id) => `switched the rule ${id}`],
  ['PATCH', '/api/v1/config', 'changed the analysis settings'],
  ['POST', '/api/v1/users', 'added a user'],
  ['PUT', '/api/v1/users/:id', 'changed a user'],
  ['PUT', '/api/v1/users/:id/reset-password', "reset a user's password"],
  ['DELETE', '/api/v1/users/:id', 'deleted a user'],
  ['POST', '/api/v1/invites', 'invited someone'],
  ['DELETE', '/api/v1/invites/:id', 'revoked an invitation'],
  ['POST', '/api/v1/invites/:id/accept', 'accepted an invitation'],
  ['POST', '/api/v1/api-keys', 'created an API key'],
  ['DELETE', '/api/v1/api-keys/:id', 'revoked an API key'],
  ['POST', '/api/v1/schedules', 'added a schedule'],
  ['PUT', '/api/v1/schedules/:id', 'changed a schedule'],
  ['DELETE', '/api/v1/schedules/:id', 'deleted a schedule'],
  ['POST', '/api/v1/schedules/:id/run', 'ran a schedule now'],
  ['POST', '/api/v1/schedules/:id/toggle', 'paused or resumed a schedule'],
  ['PUT', '/api/v1/git-credentials/:id', (id) => `saved the repository access for ${id}`],
  ['DELETE', '/api/v1/git-credentials/:id', (id) => `removed the repository access for ${id}`],
  ['POST', '/api/v1/push-hook/secret', 'set the secret for re-analysis on push'],
  ['DELETE', '/api/v1/push-hook', 'turned off re-analysis on push'],
  ['PUT', '/api/v1/production/source', "connected a project's production metrics"],
  ['DELETE', '/api/v1/production/source', "disconnected a project's production metrics"],
  ['POST', '/api/v1/production/read', "read a project's production metrics"],
  ['POST', '/api/v1/backups', 'took a backup'],
  ['POST', '/api/v1/webhooks', 'added a webhook'],
  ['PATCH', '/api/v1/webhooks/:id', 'changed a webhook'],
  ['DELETE', '/api/v1/webhooks/:id', 'removed a webhook'],
  ['POST', '/api/v1/webhooks/:id/test', 'sent a test to a webhook'],
  ['POST', '/api/v1/notifications/test', 'sent a test notification'],
];

const VERB: Record<string, string> = { GET: 'opened', HEAD: 'opened', POST: 'sent', PUT: 'changed', PATCH: 'changed', DELETE: 'deleted' };

function matches(route: string, path: string): string | null | undefined {
  const want = route.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return undefined;
  let id: string | null = null;
  for (let i = 0; i < want.length; i++) {
    if (want[i] === ':id') id = decodeURIComponent(got[i] ?? '');
    else if (want[i] !== got[i]) return undefined;
  }
  return id;
}

/** What the request did, as the rest of a sentence that starts with who did it. */
export function auditSentence(e: Pick<AuditEvent, 'method' | 'url'>, names: Names = { project: (id) => id }): string {
  const method = e.method.toUpperCase();
  const path = e.url.split('?')[0] ?? e.url;
  for (const [m, route, says] of SENTENCES) {
    if (m !== method) continue;
    const id = matches(route, path);
    if (id === undefined) continue;
    return typeof says === 'string' ? says : says(id ?? '', names);
  }
  return `${VERB[method] ?? method.toLowerCase()} ${path}`;
}

/** Who made the request: the account, or what the route says sends it when nobody was signed in. */
export function auditWho(e: Pick<AuditEvent, 'method' | 'url' | 'username'>): string {
  if (e.username) return e.username;
  const path = e.url.split('?')[0] ?? e.url;
  if (path === '/api/v1/hooks/github') return 'GitHub';
  if (path.startsWith('/api/v1/sso/callback/')) return 'The identity provider';
  return path === '/api/v1/auth/login' ? 'Someone' : 'Someone not signed in';
}

/** The whole line: who did what, and how it ended when it did not succeed. */
export function auditLine(e: Pick<AuditEvent, 'method' | 'url' | 'username' | 'statusCode'>, names?: Names): { who: string; what: string; outcome: string | null } {
  const path = e.url.split('?')[0] ?? e.url;
  const failedSignIn = path === '/api/v1/auth/login' && e.statusCode >= 400;
  return { who: auditWho(e), what: failedSignIn ? 'tried to sign in' : auditSentence(e, names), outcome: auditOutcome(e.statusCode) };
}

/** How the request ended, when it did not succeed. */
export function auditOutcome(statusCode: number): string | null {
  if (statusCode >= 500) return `failed (${statusCode})`;
  if (statusCode === 401 || statusCode === 403) return `refused (${statusCode})`;
  if (statusCode >= 400) return `not done (${statusCode})`;
  return null;
}
