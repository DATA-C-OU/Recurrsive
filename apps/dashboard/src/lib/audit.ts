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

/** With what it was done to: the `:id` of the address, or what the server says it changed, and nothing where neither does. */
type Says = string | ((id: string, names: Names) => string);

/** Method and route pattern (`:id` is one path segment) → what it did. */
const SENTENCES: ReadonlyArray<readonly [string, string, Says]> = [
  ['POST', '/api/v1/setup', 'set up the server'],
  ['POST', '/api/v1/auth/login', 'signed in'],
  ['POST', '/api/v1/hooks/push', 'told of a push'],
  ['POST', '/api/v1/hooks/github', 'told of a push'],
  ['POST', '/api/v1/auth/logout', 'signed out'],
  ['POST', '/api/v1/auth/ws-ticket', 'opened the live updates'],
  ['POST', '/api/v1/auth/refresh', 'renewed their session'],
  ['PUT', '/api/v1/auth/change-password', 'changed their password'],
  ['DELETE', '/api/v1/auth/sessions/:id', 'ended a session'],
  ['POST', '/api/v1/auth/sessions/revoke-others', 'ended their other sessions'],
  ['POST', '/api/v1/sso/exchange', 'signed in with single sign-on'],
  ['POST', '/api/v1/sso/callback/:id', (id) => `came back from the identity provider ${id}`],
  ['PUT', '/api/v1/sso/providers/:id', (id) => `saved the identity provider ${id}`],
  ['DELETE', '/api/v1/sso/providers/:id', (id) => `removed the identity provider ${id}`],
  ['POST', '/api/v1/analyze', 'ran an analysis'],
  ['POST', '/api/v1/projects', 'added a project'],
  ['PUT', '/api/v1/projects/:id', (id, n) => `changed the project ${n.project(id)}`],
  ['DELETE', '/api/v1/projects/:id', (id, n) => `deleted the project ${n.project(id)}`],
  ['PATCH', '/api/v1/opportunities/:id', 'recorded a decision on an opportunity'],
  ['POST', '/api/v1/opportunities/decisions', 'recorded a decision on an opportunity, with others'],
  ['POST', '/api/v1/opportunities/decisions/undo', 'took back a decision on an opportunity'],
  ['POST', '/api/v1/opportunities/:id/fix', 'had a fix written'],
  ['POST', '/api/v1/opportunities/:id/fix/pull-request', 'opened a fix for review'],
  ['PUT', '/api/v1/connections/accounts', (host) => `saved the token for ${host || 'a system the team works in'}`],
  ['DELETE', '/api/v1/connections/accounts', (host) => `removed the token for ${host || 'a system the team works in'}`],
  ['PUT', '/api/v1/connections/projects/:id', (id, n) => `turned issues or pull requests on or off for ${n.project(id)}`],
  ['POST', '/api/v1/ask', 'asked a question'],
  ['DELETE', '/api/v1/ask/conversations/:id', 'deleted a conversation of theirs'],
  ['POST', '/api/v1/ask/conversations/:id/stop', 'stopped an answer being made'],
  ['POST', '/api/v1/ask/conversations/:id/cards/:id', 'answered a change the assistant proposed'],
  ['PUT', '/api/v1/rules/:id', (id) => `switched the rule ${id}`],
  ['PATCH', '/api/v1/config', 'changed the analysis settings'],
  ['PUT', '/api/v1/users/:id', 'changed an account'],
  ['DELETE', '/api/v1/users/:id', 'deleted an account'],
  ['DELETE', '/api/v1/users/:id/sessions', 'signed someone out everywhere'],
  ['POST', '/api/v1/users/:id/password-link', 'made a link to a new password'],
  ['POST', '/api/v1/invites', 'invited someone'],
  ['DELETE', '/api/v1/invites/:id', 'withdrew an invitation'],
  ['POST', '/api/v1/links/open', 'opened a link to join or to a new password'],
  ['POST', '/api/v1/links/use', 'came in by a link'],
  ['POST', '/api/v1/api-keys', 'created an API key'],
  ['DELETE', '/api/v1/api-keys/:id', 'revoked an API key'],
  ['POST', '/api/v1/schedules', 'added a schedule'],
  ['PUT', '/api/v1/schedules/:id', 'changed, paused or resumed a schedule'],
  ['DELETE', '/api/v1/schedules/:id', 'deleted a schedule'],
  ['POST', '/api/v1/schedules/:id/run', 'ran a schedule now'],
  ['PUT', '/api/v1/git-credentials/:id', (id) => `saved the repository access for ${id}`],
  ['DELETE', '/api/v1/git-credentials/:id', (id) => `removed the repository access for ${id}`],
  ['POST', '/api/v1/agents/asking', 'looked at an agent that asks to act for them'],
  ['POST', '/api/v1/agents', 'answered an agent that asked to act for them'],
  ['DELETE', '/api/v1/agents/:id', 'ended what an agent may do'],
  ['POST', '/oauth/register', 'registered as an agent'],
  ['POST', '/oauth/token', 'got a pass as an agent'],
  ['POST', '/oauth/revoke', 'gave its passes back as an agent'],
  ['POST', '/mcp', 'used the tools for agents'],
  ['DELETE', '/mcp', 'left the tools for agents'],
  ['POST', '/api/v1/model/offers', 'looked up the models a key opens'],
  ['PUT', '/api/v1/model', 'chose the language model'],
  ['DELETE', '/api/v1/model', 'forgot the language model'],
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

/** What the server says a request was about, where its address does not; empty where it says nothing. */
const changedBy = ({ url, resourceId }: Pick<AuditEvent, 'url' | 'resourceId'>): string => (resourceId && !url.split('?')[0]!.split('/').includes(resourceId) ? resourceId : '');

/** What the request did, as the rest of a sentence that starts with who did it. */
export function auditSentence(e: Pick<AuditEvent, 'method' | 'url' | 'resourceId'>, names: Names = { project: (id) => id }): string {
  const method = e.method.toUpperCase();
  const path = e.url.split('?')[0] ?? e.url;
  for (const [m, route, says] of SENTENCES) {
    if (m !== method) continue;
    const id = matches(route, path);
    if (id === undefined) continue;
    return typeof says === 'string' ? says : says(id ?? changedBy(e), names);
  }
  return `${VERB[method] ?? method.toLowerCase()} ${path}`;
}

/** Who made the request: the account, or what the route says sends it when nobody was signed in. */
export function auditWho(e: Pick<AuditEvent, 'method' | 'url' | 'username' | 'resourceId'>): string {
  if (e.username) return e.username;
  const path = e.url.split('?')[0] ?? e.url;
  // By its name once it has proven itself; whoever did not is nobody the server knows
  if (path.startsWith('/api/v1/hooks/')) return changedBy(e) || (path.endsWith('/github') ? 'GitHub' : 'Someone');
  if (path.startsWith('/api/v1/sso/callback/')) return 'The identity provider';
  return path === '/api/v1/auth/login' ? 'Someone' : 'Someone not signed in';
}

/** The whole line: who did what, and how it ended when it did not succeed. */
export function auditLine(e: Pick<AuditEvent, 'method' | 'url' | 'username' | 'statusCode' | 'resourceId'>, names?: Names): { who: string; what: string; outcome: string | null } {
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
