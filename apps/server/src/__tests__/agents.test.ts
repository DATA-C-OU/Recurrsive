/**
 * An agent let in with no key copied, walked by the protocol's own client: it
 * is given an address, is told where to ask, its person says yes in the
 * dashboard (here, by the operation the page calls), and it acts for them.
 */

import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientInformationFull, type OAuthClientProvider, type OAuthDiscoveryState, type OAuthTokens } from '@modelcontextprotocol/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientOf, isRegistered, mayBeAnswered, registerClient } from '../agents/clients.js';
import { agentsOf, MOST_AGENTS, pruneAgents } from '../agents/grants.js';
import { createServer } from '../index.js';
import { generateApiKey } from '../middleware/api-keys.js';
import { updateUser } from '../middleware/users.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';
import { PRODUCT } from '#core';

const outbound = vi.hoisted(() => ({ answers: new Map<string, () => unknown>() }));
vi.mock('../security/outbound.js', async (real) => ({
  ...(await real<object>()),
  // The network, and nothing else: what a site answers at an address
  safeFetch: (url: string) => {
    const answer = outbound.answers.get(url);
    return answer ? Promise.resolve(answer()) : Promise.reject(new Error('fetch failed'));
  },
}));

const DASHBOARD = 'https://app.example.test';
const BACK = 'http://localhost:51703/callback';

let app: FastifyInstance;
let address = '';
const admin = await signIn('admin', 'agents-admin');
const analyst = await signIn('analyst', 'agents-analyst');
type Who = typeof admin;

beforeAll(async () => {
  vi.stubEnv('CORS_ORIGIN', DASHBOARD);
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  address = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  vi.stubEnv('PUBLIC_URL', address);
  await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin.headers, payload: { name: 'One', repository: 'https://github.com/acme/one' } });
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  await store.clear('agents');
  await store.clear('agent_passes');
});

const post = (url: string, payload: object, who?: Who) => app.inject({ method: 'POST', url, payload, ...(who ? { headers: who.headers } : {}) });

/** What a program keeps of itself, and the browser it opens for its person. */
class Program implements OAuthClientProvider {
  readonly redirectUrl = BACK;
  readonly clientMetadata = { client_name: 'A coding agent', redirect_uris: [BACK], token_endpoint_auth_method: 'none' };
  opened: URL | undefined;
  private info: OAuthClientInformationFull | undefined;
  private passes: OAuthTokens | undefined;
  private verifier = '';
  constructor(private readonly mark = 'its own mark') {}
  state = () => this.mark;
  clientInformation = () => this.info;
  saveClientInformation = (info: OAuthClientInformationFull) => { this.info = info; };
  tokens = () => this.passes;
  saveTokens = (tokens: OAuthTokens) => { this.passes = tokens; };
  redirectToAuthorization = (url: URL) => { this.opened = url; };
  saveCodeVerifier = (verifier: string) => { this.verifier = verifier; };
  codeVerifier = () => this.verifier;
  invalidateCredentials = () => { this.passes = undefined; };
  private found: OAuthDiscoveryState | undefined;
  saveDiscoveryState = (found: OAuthDiscoveryState) => { this.found = found; };
  discoveryState = () => this.found;
}

/** A person's yes or no, as the page of the dashboard sends it. */
const say = (asked: URL, role: string | null, who: Who) => post('/api/v1/agents', { ...Object.fromEntries(asked.searchParams), role }, who);

const connect = async (transport: StreamableHTTPClientTransport): Promise<Client> => {
  const client = new Client({ name: 'an-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(transport);
  return client;
};

/** An agent of a person's that is let in. */
async function letIn(who: Who, role: string): Promise<{ program: Program; client: Client }> {
  const program = new Program();
  const url = new URL(`${address}/mcp`);
  const asking = new StreamableHTTPClientTransport(url, { authProvider: program });
  await expect(connect(asking)).rejects.toThrow(UnauthorizedError);
  const answer = new URL((await say(program.opened!, role, who)).json().data.goes_to as string);
  await asking.finishAuth(answer.searchParams);
  return { program, client: await connect(new StreamableHTTPClientTransport(url, { authProvider: program })) };
}

describe('an agent that is given an address and nothing else', () => {
  it('sends its person to the dashboard, and acts for them with the role they gave it', async () => {
    const { program, client } = await letIn(admin, 'viewer');
    // The page is the dashboard's; everything it was asked with is in its address
    expect(`${program.opened!.origin}${program.opened!.pathname}`).toBe(`${DASHBOARD}/connect`);
    expect(program.opened!.searchParams.get('resource')).toBe(`${address}/mcp`);

    // An admin let it read, and no more: it is not even shown the rest
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('what_next');
    expect(tools.map((t) => t.name)).not.toContain('decide_opportunities');
    const { content } = await client.callTool({ name: 'list_projects', arguments: {} });
    expect(JSON.stringify(content)).toContain('acme/one');
    await client.close();

    const mine = (await app.inject({ method: 'GET', url: '/api/v1/agents', headers: admin.headers })).json().data;
    expect(mine).toEqual([{ id: expect.any(String), name: 'A coding agent', site: null, opens: 'tools', role: 'viewer', createdAt: expect.any(String), lastUsedAt: expect.any(String) }]);
    expect((await app.inject({ method: 'GET', url: '/api/v1/agents', headers: analyst.headers })).json().data).toEqual([]);
  });

  it('trades its pass for the next when that ends, and is over the moment its person ends it', async () => {
    const { program, client } = await letIn(analyst, 'analyst');
    const before = program.tokens()!;
    const row = (await store.entries<{ is: string }>('agent_passes')).find(([, p]) => p.is === 'access')!;
    await store.set('agent_passes', row[0], { ...row[1], until: Date.now() - 1 });
    expect((await client.listTools()).tools.length).toBeGreaterThan(5); // it asked for the next by itself
    expect(program.tokens()!.access_token).not.toBe(before.access_token);

    const [agent] = await agentsOf(analyst.id);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/agents/${agent!.id}`, headers: analyst.headers })).statusCode).toBe(204);
    await expect(client.listTools()).rejects.toThrow(UnauthorizedError);
    expect(await store.count('agent_passes')).toBe(0);
    await client.close();
  });

  it('is told no when its person says no', async () => {
    const program = new Program();
    const asking = new StreamableHTTPClientTransport(new URL(`${address}/mcp`), { authProvider: program });
    await expect(connect(asking)).rejects.toThrow(UnauthorizedError);
    const answer = new URL((await say(program.opened!, null, admin)).json().data.goes_to as string);
    expect(Object.fromEntries(answer.searchParams)).toEqual({ error: 'access_denied', state: 'its own mark', iss: address });
    expect(await store.count('agent_passes')).toBe(0);
  });

  it('is asked for at the dashboard\'s address too, which passes it on', async () => {
    const via = { 'x-forwarded-host': 'app.example.test', 'x-forwarded-proto': 'https' };
    const refused = await app.inject({ method: 'POST', url: '/mcp', headers: via, payload: { jsonrpc: '2.0', id: 1, method: 'ping' } });
    expect([refused.statusCode, refused.headers['www-authenticate']]).toEqual([401, `Bearer resource_metadata="${DASHBOARD}/.well-known/oauth-protected-resource/mcp"`]);
    expect((await app.inject({ method: 'GET', url: '/.well-known/oauth-protected-resource/mcp', headers: via })).json()).toMatchObject({ resource: `${DASHBOARD}/mcp`, authorization_servers: [DASHBOARD] });
    expect((await app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server', headers: via })).json()).toMatchObject({ issuer: DASHBOARD, authorization_endpoint: `${DASHBOARD}/connect`, token_endpoint: `${DASHBOARD}/oauth/token` });
    // Where others reach it, another program of somebody's own computer does not pass for it; where nobody does, it is there
    const named = async (origin: string) => (await post('/api/v1/agents/asking', await asks({ resource: `${origin}/mcp` }), analyst)).statusCode;
    expect([await named(DASHBOARD), await named(address), await named('http://localhost:9999')]).toEqual([200, 200, 400]);
    vi.stubEnv('CORS_ORIGIN', 'http://localhost:3100');
    expect([await named('http://localhost:3100'), await named('http://localhost:3000'), await named(DASHBOARD)]).toEqual([200, 200, 400]);
    vi.stubEnv('CORS_ORIGIN', DASHBOARD);
    // An address that is not this server's is not repeated, whoever says it
    const elsewhere = await app.inject({ method: 'GET', url: '/.well-known/oauth-protected-resource/mcp', headers: { host: 'evil.example.test', 'x-forwarded-host': 'evil.example.test' } });
    expect(elsewhere.statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// What an attacker would try
// ---------------------------------------------------------------------------

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const register = (redirect_uris: string[], client_name = 'An agent') => post('/oauth/register', { client_name, redirect_uris });

/** What an honest program asks with; each case changes one thing of it. */
async function asks(changed: Record<string, string> = {}): Promise<Record<string, string>> {
  const client = (await register([BACK])).json() as { client_id: string };
  return { response_type: 'code', client_id: client.client_id, redirect_uri: BACK, code_challenge: challenge, code_challenge_method: 'S256', resource: `${address}/mcp`, ...changed };
}
const codeOf = async (asked: Record<string, string>, who = analyst): Promise<string> => new URL((await post('/api/v1/agents', { ...asked, role: 'analyst' }, who)).json().data.goes_to as string).searchParams.get('code')!;
const collectWith = (body: Record<string, string>) => app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(body).toString() });

describe('who may ask, and for what', () => {
  it('is answered only where it said it is: not at another address, another port of a site, or an address that runs', async () => {
    expect((await post('/api/v1/agents/asking', await asks(), analyst)).json().data).toEqual({ name: 'An agent', site: null, opens: 'tools', answered_at: { kind: 'computer', name: 'localhost' }, roles: ['viewer', 'analyst'] });
    for (const redirect_uri of ['https://evil.example.test/callback', 'http://localhost:51703/other', 'http://localhost.evil.example.test/callback']) {
      const res = await post('/api/v1/agents', { ...await asks({ redirect_uri }), role: 'viewer' }, analyst);
      expect([res.statusCode, res.json().code], redirect_uri).toEqual([400, 'AGENT_REFUSED']);
    }
    // A program takes the port it finds free on this computer
    expect((await post('/api/v1/agents/asking', await asks({ redirect_uri: 'http://localhost:40999/callback' }), analyst)).statusCode).toBe(200);
    expect(isRegistered('https://a.example.test:8443/cb', ['https://a.example.test/cb'])).toBe(false);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://example.test/cb', 'https://a.example.test/cb#x', 'https://me:pw@a.example.test/cb', 'not an address']) {
      expect(mayBeAnswered(bad), bad).toBe(false);
      expect((await register([bad])).json(), bad).toMatchObject({ error: 'invalid_client_metadata' });
    }
    for (const good of ['https://a.example.test/cb', 'http://127.0.0.1:1/cb', 'http://[::1]/cb', 'cursor://an.app/oauth/callback']) expect(mayBeAnswered(good), good).toBe(true);
  });

  it('asks for this server and with a challenge, or is refused: a pass for here is given to nobody who names another', async () => {
    for (const changed of [{ resource: 'https://evil.example.test/mcp' }, { resource: `${address}/api` }, { code_challenge_method: 'plain' }, { code_challenge: 'short' }, { response_type: 'token' }, { client_id: 'whoever' }]) {
      const res = await post('/api/v1/agents', { ...await asks(changed), role: 'viewer' }, analyst);
      expect([res.statusCode, res.json().code], JSON.stringify(changed)).toEqual([400, 'AGENT_REFUSED']);
    }
    expect(await store.count('agent_passes')).toBe(0);
  });

  it('is known by the site its description is on, which has to describe it', async () => {
    const id = 'https://agent.example.test/oauth/client.json';
    const answers = (body: string, status = 200) => outbound.answers.set(id, () => new Response(body, { status }));
    answers(JSON.stringify({ client_id: 'https://other.example.test/client.json', redirect_uris: [BACK] }));
    await expect(clientOf(id)).rejects.toThrow(/does not describe it/);
    answers('x'.repeat(30_000));
    await expect(clientOf(id)).rejects.toThrow(/too long/);
    answers('moved', 302);
    await expect(clientOf(id)).rejects.toThrow(/answers 302/);
    answers(JSON.stringify({ client_id: id, client_name: '  A real \n agent ', redirect_uris: ['http://localhost/callback'], logo_uri: 'https://x.example.test/l.png' }));
    expect(await clientOf(id)).toEqual({ id, name: 'A real agent', site: 'agent.example.test', redirects: ['http://localhost/callback'] });
    expect((await post('/api/v1/agents/asking', await asks({ client_id: id }), analyst)).json().data).toMatchObject({ name: 'A real agent', site: 'agent.example.test' });
    await expect(clientOf('http://agent.example.test/client.json')).rejects.toThrow(/in a way this server knows/);
  });

  it('is what it registered as: its id cannot be made up or changed', async () => {
    const { id } = registerClient({ client_name: 'Mine', redirect_uris: [BACK] });
    expect(await clientOf(id)).toMatchObject({ name: 'Mine', redirects: [BACK] });
    const changed = `reg.${Buffer.from(JSON.stringify(['Mine', ['https://evil.example.test/cb']])).toString('base64url')}.${id.split('.')[2]}`;
    for (const made of [changed, 'reg.', 'reg.x.y']) await expect(clientOf(made), made).rejects.toThrow(/not registered/);
  });

  it('is let in by a person who is signed in, for no more than they may do', async () => {
    const asked = { ...await asks(), role: 'admin' };
    expect((await post('/api/v1/agents', asked, analyst)).json()).toMatchObject({ error: 'Forbidden', message: expect.stringContaining('You are analyst here') });
    expect((await post('/api/v1/agents', asked)).statusCode).toBe(401);
    const { key } = await generateApiKey('ci', admin.id, 'admin');
    expect((await app.inject({ method: 'POST', url: '/api/v1/agents', headers: { 'x-api-key': key }, payload: asked })).statusCode).toBe(403);
  });
});

describe('what an agent gets in with', () => {
  const access = async (role = 'analyst', who = analyst) => {
    const asked = await asks();
    const code = new URL((await post('/api/v1/agents', { ...asked, role }, who)).json().data.goes_to as string).searchParams.get('code')!;
    return { asked, ...(await collectWith({ grant_type: 'authorization_code', code, client_id: asked['client_id']!, redirect_uri: BACK, code_verifier: verifier })).json() as { access_token: string; refresh_token: string } };
  };

  it('is given once, to the program that asked, which has to prove it is that one', async () => {
    const asked = await asks();
    const whole = { grant_type: 'authorization_code', client_id: asked['client_id']!, redirect_uri: BACK, code_verifier: verifier };
    for (const changed of [{ code_verifier: randomBytes(32).toString('base64url') }, { client_id: 'another' }, { redirect_uri: 'http://localhost:1/callback' }]) {
      expect((await collectWith({ ...whole, code: await codeOf(asked), ...changed })).json(), JSON.stringify(changed)).toMatchObject({ error: 'invalid_grant' });
    }
    const code = await codeOf(asked);
    const [one, two] = await Promise.all([collectWith({ ...whole, code }), collectWith({ ...whole, code })]);
    expect([one.statusCode, two.statusCode].sort()).toEqual([200, 400]);
    expect(await agentsOf(analyst.id)).toHaveLength(1);
    expect((await collectWith({ grant_type: 'password', client_id: 'x' })).json()).toMatchObject({ error: 'unsupported_grant_type' });
  });

  it('is good for the tools and not for the API behind them, and cannot make a key', async () => {
    const { access_token } = await access();
    const headers = { authorization: `Bearer ${access_token}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/projects', headers })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/v1/projects', headers: { ...headers, [`x-${PRODUCT.id}-within`]: 'a guess' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers, payload: { name: 'mine now' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/mcp', headers, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).statusCode).toBe(200);
  });

  it('is good for all of the API where that is what it asked for, and only a program on the person\'s own computer may', async () => {
    const asked = await asks({ resource: `${address}/api/v1` });
    expect((await post('/api/v1/agents/asking', asked, admin)).json().data).toMatchObject({ opens: 'api', roles: ['viewer', 'analyst', 'admin'] });
    const { access_token } = (await collectWith({ grant_type: 'authorization_code', code: await codeOf(asked), client_id: asked['client_id']!, redirect_uri: BACK, code_verifier: verifier })).json() as { access_token: string };
    const headers = { authorization: `Bearer ${access_token}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers })).json().data).toMatchObject({ username: 'agents-analyst', role: 'analyst' });
    // Still not a person who is signed in: it makes no key and lets nobody else in
    expect((await app.inject({ method: 'POST', url: '/api/v1/api-keys', headers, payload: { name: 'mine now' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/v1/agents', headers, payload: { ...await asks(), role: 'viewer' } })).statusCode).toBe(403);

    for (const redirect of ['https://a.example.test/cb', 'cursor://an.app/cb']) {
      const { client_id } = (await register([redirect])).json() as { client_id: string };
      expect((await post('/api/v1/agents/asking', { ...asked, client_id, redirect_uri: redirect }, admin)).json(), redirect).toMatchObject({ code: 'AGENT_REFUSED', message: expect.stringContaining('only a program on your own computer') });
    }
  });

  it('ends for whoever copied it: a pass that was traded already and comes back later ends the agent', async () => {
    const { asked, refresh_token } = await access();
    const next = () => collectWith({ grant_type: 'refresh_token', refresh_token, client_id: asked['client_id']! });
    expect((await collectWith({ grant_type: 'refresh_token', refresh_token, client_id: 'another' })).statusCode).toBe(400);
    expect([(await next()).statusCode, (await next()).statusCode], 'two windows of one agent at once').toEqual([200, 200]);
    const [key, pass] = (await store.entries<{ is: string; tradedAt: number | null }>('agent_passes')).find(([, p]) => p.is === 'refresh' && p.tradedAt !== null)!;
    await store.set('agent_passes', key, { ...pass, tradedAt: Date.now() - 120_000 });
    expect((await next()).statusCode).toBe(400);
    expect(await agentsOf(analyst.id)).toEqual([]);
    expect(await store.count('agent_passes')).toBe(0);
  });

  it('follows its person: with their role when that is lowered, not at all once they are disabled or gone, and it can be given back', async () => {
    const person = await signIn('admin', 'agents-changing');
    const { access_token } = await access('admin', person);
    const tools = async () => app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${access_token}` }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect((await tools()).body).toContain('add_webhook');
    await updateUser(person.id, { role: 'viewer' });
    expect((await tools()).body).not.toContain('add_webhook');
    expect((await app.inject({ method: 'GET', url: `/api/v1/users/${person.id}/access`, headers: admin.headers })).json().data.agents).toMatchObject([{ name: 'An agent', role: 'admin' }]);
    await updateUser(person.id, { status: 'disabled' });
    expect((await tools()).statusCode).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/users/${person.id}`, headers: admin.headers })).statusCode).toBe(200);
    expect(await store.count('agents')).toBe(0);

    const { refresh_token } = await access();
    expect((await post('/oauth/revoke', { token: refresh_token })).statusCode).toBe(200);
    expect((await post('/oauth/revoke', { token: 'nobody’s' })).statusCode).toBe(200);
    expect(await store.count('agents')).toBe(0);
  });

  it('is forgotten when nobody uses it, and one person keeps so many', async () => {
    await access();
    await pruneAgents(Date.now() + 2 * 3_600_000);
    expect([await store.count('agents'), await store.count('agent_passes')], 'the pass of an hour is gone, the agent is not').toEqual([1, 1]);
    await pruneAgents(Date.now() + 91 * 86_400_000);
    expect([await store.count('agents'), await store.count('agent_passes')]).toEqual([0, 0]);
    for (let i = 0; i < MOST_AGENTS; i++) await store.set('agents', `a${i}`, { id: `a${i}`, userId: analyst.id, createdAt: new Date(i * 1000).toISOString(), lastUsedAt: null });
    await access();
    const left = await agentsOf(analyst.id);
    expect(left).toHaveLength(MOST_AGENTS);
    expect(left.map((a) => a.id)).not.toContain('a0');
  });
});
