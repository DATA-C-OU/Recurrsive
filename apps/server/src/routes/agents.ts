/**
 * @module server/routes/agents
 *
 * How an agent comes to act for a person, with no key copied: the agent is
 * given this server's address and nothing else, opens the dashboard, and the
 * person signed in there says yes (OAuth 2.1 as the Model Context Protocol
 * has it: the two documents that say where to ask, the registration, and the
 * code traded for passes). Then a person's agents, each of which they can end.
 *
 * The same addresses work under the dashboard's own, which passes them on:
 * the one address a person knows is enough.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { agree, collect, endAgents, agentsOf, findAgent, giveBack, trade, type Agent, type Opens, type Passes } from '../agents/grants.js';
import { ClientError, clientOf, isRegistered, registerClient, staysHere, type Client } from '../agents/clients.js';
import { dashboardLink } from '../dashboard-links.js';
import type { AuthUser } from '../middleware/auth.js';
import { hasMinRole, type Role } from '../middleware/rbac.js';
import { addressAsked, isOwnAddress } from '../public-address.js';
import * as S from '../schemas.js';
import { PRODUCT } from '#core';

/** Where an agent sends its person, on the dashboard. */
const PAGE = 'connect';

/** The roles a person can let an agent have, the least first. */
const ROLES = ['viewer', 'analyst', 'admin'] as const satisfies readonly Role[];

/** An agent of a person's, as a list shows it: never what it gets in with. */
interface ShownAgent extends Omit<Agent, 'userId' | 'clientId'> { owner?: string }

export const shownAgent = ({ userId: _whose, clientId: _of, ...shown }: Agent): ShownAgent => shown;

/** What an agent asks its person, as its address in the dashboard carries it. */
interface Asks {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state?: string;
  resource: string;
  scope?: string;
}

const TEXT = { type: 'string', maxLength: 4_000 } as const;
const ASKS = {
  response_type: { ...TEXT, description: '`code`' },
  client_id: { ...TEXT, description: 'Which program asks' },
  redirect_uri: { ...TEXT, description: 'Where it is answered' },
  code_challenge: { ...TEXT, description: 'What shows, later, that the program that collects is the one that asked (S256)' },
  code_challenge_method: { ...TEXT, description: '`S256`' },
  state: { ...TEXT, description: 'Its own mark, given back as it is' },
  resource: { ...TEXT, description: 'What it is to use: this server’s address with `/mcp`, or with `/api/v1` for a program on the person’s own computer' },
  scope: { ...TEXT, description: 'Not used: its person says what it may do' },
} as const;
const REQUIRED = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'resource'] as const;

/** The program that asks, once everything it asks with is in order. @throws {ClientError} when something is not, in words for its person. */
async function asking(asks: Asks): Promise<{ client: Client; opens: Opens }> {
  const client = await clientOf(asks.client_id);
  if (!isRegistered(asks.redirect_uri, client.redirects)) throw new ClientError('It asks to be answered at an address it did not say was its own.');
  if (asks.response_type !== 'code' || asks.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(asks.code_challenge)) {
    throw new ClientError('It asks in a way that is not safe (it has to use a code with an S256 challenge). A newer version of it may.');
  }
  const opens = whatOpens(asks.resource);
  if (!opens) throw new ClientError(`It asks for ${asks.resource}, which this server does not know as its own. Its dashboard's address is one it knows, and PUBLIC_URL says another.`);
  // All of the API is for the person's own computer: a site would have it from anywhere
  if (opens === 'api' && !staysHere(asks.redirect_uri)) throw new ClientError('It asks to use all of this server, which only a program on your own computer may.');
  return { client, opens };
}

/** What of this server a program names; null for anything that is not known as its own. One that names another server would hand what it gets to that one. */
function whatOpens(resource: string): Opens | null {
  if (!URL.canParse(resource)) return null;
  const { origin, pathname } = new URL(resource);
  if (!isOwnAddress(origin)) return null;
  return pathname === '/mcp' ? 'tools' : pathname === '/api/v1' ? 'api' : null;
}

/** The answer an agent waits for, at the address it is waiting on. */
function answered(asks: Asks, said: Record<string, string>): string {
  const to = new URL(asks.redirect_uri);
  // Who answers (RFC 9207): the address it was asked at, which is the one it names as what it is to act on
  for (const [name, value] of Object.entries({ ...said, ...(asks.state === undefined ? {} : { state: asks.state }), iss: new URL(asks.resource).origin })) to.searchParams.set(name, value);
  return to.href;
}

/** What went wrong for a program, in the form its library reads (RFC 6749, 5.2). */
interface OAuthError { error: 'invalid_request' | 'invalid_grant' | 'invalid_client_metadata' | 'unsupported_grant_type'; error_description: string }

const refused = (reply: FastifyReply, error: OAuthError['error'], error_description: string) => {
  const said: OAuthError = { error, error_description };
  return reply.status(400).send(said);
};

/** A person's agent has a pass for an hour, and one to trade for the next. */
const given = (reply: FastifyReply, { access, refresh, seconds }: Passes) =>
  reply.status(200).send({ access_token: access, token_type: 'Bearer' as const, expires_in: seconds, refresh_token: refresh });

/** Where an agent asks: the address of this server it used, and the page of the dashboard where its person is asked. Null when either is not known. */
function asksAt(request: FastifyRequest): { at: string; page: string } | null {
  const at = addressAsked(request);
  const page = dashboardLink(PAGE);
  return at === null || page === null ? null : { at, page };
}

/** What tells a program that is not let in where it can ask: a header beside every 401 of `/mcp`. */
export function whereToAsk(request: FastifyRequest): string {
  const asks = asksAt(request);
  return asks ? `Bearer resource_metadata="${asks.at}/.well-known/oauth-protected-resource/mcp"` : 'Bearer';
}

const NOBODY_TO_ASK = 'Nobody can be asked here: this server has to know its own address (PUBLIC_URL) and its dashboard’s (DASHBOARD_URL). The dashboard’s address with /mcp works without the first. Or connect with an API key.';

export async function registerAgentRoutes(app: FastifyInstance): Promise<void> {
  // ─── Where to ask ──────────────────────────────────────────────────────────

  app.get('/.well-known/oauth-protected-resource/mcp', async (request, reply) => {
    const asks = asksAt(request);
    if (!asks) return reply.status(404).send({ error: 'Not Found', message: NOBODY_TO_ASK });
    return reply.status(200).send({ resource: `${asks.at}/mcp`, authorization_servers: [asks.at], bearer_methods_supported: ['header'], resource_name: PRODUCT.name });
  });

  app.get('/.well-known/oauth-authorization-server', async (request, reply) => {
    const asks = asksAt(request);
    if (!asks) return reply.status(404).send({ error: 'Not Found', message: NOBODY_TO_ASK });
    const { at, page } = asks;
    return reply.status(200).send({
      issuer: at,
      authorization_endpoint: page,
      token_endpoint: `${at}/oauth/token`,
      registration_endpoint: `${at}/oauth/register`,
      revocation_endpoint: `${at}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  // ─── What a program sends ──────────────────────────────────────────────────

  // A field these do not know is left aside, as OAuth asks: a client says more of itself than a server reads
  app.post<{ Body: Record<string, unknown> }>('/oauth/register', {
    schema: {
      body: {
        type: 'object', additionalProperties: true,
        properties: {
          client_name: { type: 'string', maxLength: 200, description: 'What the program is called' },
          redirect_uris: { type: 'array', items: { type: 'string', maxLength: 500 }, description: 'Where it may be answered' },
        },
      },
    },
  }, async (request, reply) => {
    try {
      const { id, name, redirects } = registerClient(request.body);
      return await reply.status(201).send({
        client_id: id, client_name: name, redirect_uris: [...redirects], client_id_issued_at: Math.floor(Date.now() / 1000),
        token_endpoint_auth_method: 'none' as const, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      });
    } catch (err) {
      if (err instanceof ClientError) return refused(reply, 'invalid_client_metadata', err.message);
      throw err;
    }
  });

  app.post<{ Body: { grant_type: string; client_id: string; code?: string; redirect_uri?: string; code_verifier?: string; refresh_token?: string } }>('/oauth/token', {
    schema: {
      body: {
        type: 'object', required: ['grant_type', 'client_id'], additionalProperties: true,
        properties: {
          grant_type: { ...TEXT, description: '`authorization_code`, or `refresh_token`' },
          client_id: { ...TEXT, description: 'Which program asks' },
          code: { ...TEXT, description: 'What its person’s yes was answered with' },
          redirect_uri: { ...TEXT, description: 'Where that was answered' },
          code_verifier: { ...TEXT, description: 'What the challenge was made of' },
          refresh_token: { ...TEXT, description: 'The pass to trade for the next' },
        },
      },
    },
  }, async (request, reply) => {
    const { grant_type: kind, client_id: clientId, code = '', redirect_uri: redirect = '', code_verifier: verifier = '', refresh_token: refresh = '' } = request.body;
    if (kind !== 'authorization_code' && kind !== 'refresh_token') return refused(reply, 'unsupported_grant_type', 'This server takes authorization_code and refresh_token.');
    const passes = kind === 'refresh_token' ? await trade(refresh, clientId) : await collect({ code, clientId, redirect, verifier });
    return passes ? given(reply, passes) : refused(reply, 'invalid_grant', 'It is spent, late or not yours. Ask your person again.');
  });

  app.post<{ Body: { token: string } }>('/oauth/revoke', {
    schema: { body: { type: 'object', required: ['token'], additionalProperties: true, properties: { token: { ...TEXT, description: 'Either pass of the agent that is done' } } } },
  }, async (request, reply) => {
    await giveBack(request.body.token);
    return reply.status(200).send({}); // whether there was such a one is not said (RFC 7009)
  });

  // ─── What a person says ────────────────────────────────────────────────────

  const userOf = (request: FastifyRequest): AuthUser => (request as FastifyRequest & { user: AuthUser }).user;

  app.post<{ Body: Asks }>('/api/v1/agents/asking', {
    config: { access: 'viewer', changes: false },
    schema: { body: { type: 'object', required: [...REQUIRED], additionalProperties: false, properties: ASKS } },
  }, async (request, reply) => {
    const { role } = userOf(request);
    try {
      const { client: { name, site }, opens } = await asking(request.body);
      const to = new URL(request.body.redirect_uri);
      return await reply.status(200).send({
        data: {
          name, site, opens,
          /** Where the answer goes: a program on the person's own computer, or a site. */
          answered_at: to.protocol === 'https:' ? { kind: 'site' as const, name: to.hostname } : { kind: 'computer' as const, name: to.protocol === 'http:' ? to.hostname : to.protocol.replace(/:$/, '') },
          /** What it may be let do: no more than who is asked. */
          roles: ROLES.filter((r) => hasMinRole(role, r)),
        },
      });
    } catch (err) {
      if (err instanceof ClientError) return reply.status(400).send({ error: 'Bad Request', message: err.message, code: 'AGENT_REFUSED' });
      throw err;
    }
  });

  app.post<{ Body: Asks & { role: Role | null } }>('/api/v1/agents', {
    config: { access: 'viewer' },
    schema: { body: { type: 'object', required: [...REQUIRED, 'role'], additionalProperties: false, properties: { ...ASKS, role: { anyOf: [S.role, { type: 'null' }], description: 'The most it may do; `null` says no' } } } },
  }, async (request, reply) => {
    const { role, ...asks } = request.body;
    const user = userOf(request);
    if (user.authMethod !== 'jwt') return reply.status(403).send({ error: 'Forbidden', message: 'A person says this, signed in to the dashboard: not a key, and not another agent.' });
    if (role !== null && !hasMinRole(user.role, role)) return reply.status(403).send({ error: 'Forbidden', message: `You are ${user.role} here, and an agent does no more than you may.` });
    try {
      const { client: { id, name, site }, opens } = await asking(asks);
      const said: Record<string, string> = role === null ? { error: 'access_denied' } : { code: await agree({ userId: user.id, opens, role, client: { id, name, site }, redirect: asks.redirect_uri, challenge: asks.code_challenge }) };
      return await reply.status(200).send({ data: { goes_to: answered(asks, said) } });
    } catch (err) {
      if (err instanceof ClientError) return reply.status(400).send({ error: 'Bad Request', message: err.message, code: 'AGENT_REFUSED' });
      throw err;
    }
  });

  app.get('/api/v1/agents', { config: { access: 'viewer' } }, async (request, reply) =>
    reply.status(200).send({ data: (await agentsOf(userOf(request).id)).map(shownAgent) }));

  app.delete<{ Params: { id: string } }>('/api/v1/agents/:id', { config: { access: 'viewer' } }, async (request, reply) => {
    const user = userOf(request);
    const agent = await findAgent(request.params.id);
    if (!agent || (agent.userId !== user.id && user.role !== 'admin')) return reply.status(404).send({ error: 'Not Found', message: 'There is no such agent of yours.' });
    await endAgents([agent.id]);
    return reply.status(204).send();
  });
}
