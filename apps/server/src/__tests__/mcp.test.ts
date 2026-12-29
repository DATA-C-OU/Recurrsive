/**
 * This server as an MCP server, asked by the protocol's own client over a
 * real connection: an address and a key are all an agent is given.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { FastifyInstance } from 'fastify';
import { PRODUCT, VERSION } from '#core';
import { serverTools } from '#tools';
import { createServer } from '../index.js';
import { generateApiKey } from '../middleware/api-keys.js';
import { signIn } from './helpers/sign-in.js';

let app: FastifyInstance;
let address = '';
const admin = await signIn('admin', 'mcp-admin');
const viewer = await signIn('viewer', 'mcp-viewer');
const keys = { admin: (await generateApiKey('an agent', admin.id, 'admin')).key, viewer: (await generateApiKey('an agent', viewer.id, 'viewer')).key };

beforeAll(async () => {
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  address = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  for (const name of ['One', 'Two']) await app.inject({ method: 'POST', url: '/api/v1/projects', headers: admin.headers, payload: { name, repository: `https://github.com/acme/${name.toLowerCase()}` } });
});
afterAll(() => app.close());

/** The protocol as it is, and as clients that came before spoke it. */
const VERSIONS = { 'of the newest version': { pin: '2026-07-28' }, 'of an earlier version': 'legacy' } as const;

async function connected<T>(headers: Record<string, string>, work: (client: Client) => Promise<T>, query = '', mode: (typeof VERSIONS)[keyof typeof VERSIONS] = VERSIONS['of the newest version']): Promise<T> {
  const client = new Client({ name: 'an-agent', version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${address}/mcp${query}`), { requestInit: { headers: { ...headers, 'user-agent': 'an-agent/1.0' } } }));
  try {
    return await work(client);
  } finally {
    await client.close();
  }
}
const said = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> => {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>)[0]!.text, isError: result.isError === true };
};

describe('an agent given this server\'s address and a key', () => {
  it.each(Object.entries(VERSIONS))('%s is told what the server is and how to work with it, and reads with the rights of the key\'s owner', async (_name, mode) => {
    await connected({ 'x-api-key': keys.viewer }, async (client) => {
      expect(client.getNegotiatedProtocolVersion()).toBe(typeof mode === 'string' ? '2025-11-25' : mode.pin);
      expect(client.getServerVersion()).toMatchObject({ name: PRODUCT.id, version: VERSION });
      expect(client.getInstructions()).toContain('what_next says what to do next');
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(serverTools().filter((t) => t.nature.role === 'viewer').map((t) => t.name).sort());
      expect(JSON.parse((await said(client, 'list_projects')).text).projects.map((p: { name: string }) => p.name).sort()).toEqual(['One', 'Two']);
      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri)).toContain(`${PRODUCT.scheme}projects/list`);
      expect(resources.map((r) => r.uri)).not.toContain(`${PRODUCT.scheme}webhooks/status`);
      const { contents } = await client.readResource({ uri: `${PRODUCT.scheme}platform/status` });
      expect((contents[0] as { text: string }).text).toContain(`**Server:** ${address}`);
      // A server of several projects offers the pages of each by its name, and nobody has to say first which one is meant
      expect(resources.filter((r) => r.uri.endsWith('/timeline')).map((r) => [r.uri, r.title]).sort()).toEqual([[`${PRODUCT.scheme}projects/one/timeline`, 'One: timeline'], [`${PRODUCT.scheme}projects/two/timeline`, 'Two: timeline']]);
      await expect(client.readResource({ uri: `${PRODUCT.scheme}projects/two/timeline` })).rejects.toThrow(/has no analysis of "two" yet/);
      await expect(client.readResource({ uri: `${PRODUCT.scheme}projects/three/timeline` })).rejects.toThrow(/has no project "three"/);
      const { completion } = await client.complete({ ref: { type: 'ref/resource', uri: `${PRODUCT.scheme}projects/{project}/summary` }, argument: { name: 'project', value: 't' } });
      expect(completion.values).toEqual(['two']);
    }, '', mode);
  });

  it('may send the key the one way many clients know, as a bearer; an admin\'s has every tool', async () => {
    const { tools } = await connected({ authorization: `Bearer ${keys.admin}` }, (client) => client.listTools());
    expect(tools.map((t) => t.name).sort()).toEqual(serverTools().map((t) => t.name).sort());
    await expect(connected({ authorization: 'Bearer rk_not-a-key' }, (client) => client.listTools())).rejects.toThrow(/401|Unauthorized/);
    await expect(connected({}, (client) => client.listTools())).rejects.toThrow(/401|Unauthorized/);
  });

  it('is about the project its address names, and says what to do when none is named', async () => {
    const [named, unnamed] = [
      await connected({ 'x-api-key': keys.viewer }, (client) => said(client, 'check_gate'), '?project=one'),
      await connected({ 'x-api-key': keys.viewer }, (client) => said(client, 'check_gate')),
    ];
    expect(named).toMatchObject({ isError: true, text: expect.stringContaining('has no analysis of "one" yet') });
    expect(unnamed).toMatchObject({ isError: true, text: expect.stringContaining('several projects and none is named. Pass `project`') });
    // Nor is it told to set the variables of a process it does not have
    for (const { text } of [named, unnamed]) expect(text).not.toMatch(new RegExp(`${PRODUCT.settings}|MCP server's environment`));
  });

  it('leaves its reads in the audit trail as its owner\'s, by its own name', async () => {
    await connected({ 'x-api-key': keys.viewer }, (client) => said(client, 'compare_projects'));
    const trail = (await app.inject({ method: 'GET', url: '/api/v1/audit?action=read&limit=50', headers: admin.headers })).json().data as Array<{ url: string; userId: string; userAgent: string }>;
    expect(trail.find((e) => e.url.startsWith('/api/v1/projects/compare/health'))).toMatchObject({ userId: viewer.id, userAgent: `${PRODUCT.mcpCommand}/${VERSION} (an-agent/1.0)` });
  });

  it('offers a person jobs to start by name, which ask of a role only what it may use', async () => {
    for (const key of [keys.viewer, keys.admin]) {
      await connected({ 'x-api-key': key }, async (client) => {
        const tools = new Set((await client.listTools()).tools.map((t) => t.name));
        const { prompts } = await client.listPrompts();
        expect(prompts.map((p) => p.name)).toEqual(['fix', 'brief']); // a review of a change is of the files on a machine
        for (const { name } of prompts) {
          const { messages } = await client.getPrompt({ name, arguments: { project: 'one' } });
          const text = messages.map((m) => (m.content.type === 'text' ? m.content.text : '')).join('\n');
          expect(text).toContain('the project one');
          expect([...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(([, tool = '']) => tool).filter((tool) => !tools.has(tool)), name).toEqual([]);
        }
      });
    }
  });

  it('is not spoken to by a page of a site that is not its own', async () => {
    vi.stubEnv('CORS_ORIGIN', 'https://app.example.test');
    try {
      const from = async (origin: string): Promise<number> => (await fetch(`${address}/mcp`, {
        method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        headers: { origin, 'x-api-key': keys.viewer, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      })).status;
      expect([await from('https://app.example.test'), await from('https://elsewhere.example.test')]).toEqual([200, 403]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('holds nothing between two exchanges: no stream to open, no session to end', async () => {
    for (const method of ['GET', 'DELETE']) {
      const res = await fetch(`${address}/mcp`, { method, headers: { 'x-api-key': keys.viewer } });
      expect([res.status, res.headers.get('allow')]).toEqual([405, 'POST']);
    }
    // Nor can a client of the newest version wait here for something to be said: it is told so at once
    await connected({ 'x-api-key': keys.viewer }, async (client) => {
      expect(client.getServerCapabilities()?.tools?.listChanged ?? false).toBe(false);
      await expect(client.listen({ toolsListChanged: true })).rejects.toThrow();
    });
    const odd = await fetch(`${address}/mcp`, { method: 'POST', headers: { 'x-api-key': keys.viewer, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"hello":1}' });
    expect(odd.status).toBe(400);
  });
});
