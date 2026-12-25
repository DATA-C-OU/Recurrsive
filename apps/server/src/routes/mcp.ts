/**
 * @module @recurrsive/server/routes/mcp
 *
 * `POST /mcp`: this server as a Model Context Protocol server, for any agent
 * that is given its address and a key: no program to install beside it. The
 * tools, resources and prompts are those of `@recurrsive/tools`, as many as
 * the role of whoever the key is of may use, and each goes through this
 * server's own routes as them. One exchange is one request, as the protocol
 * has it since 2026-07-28; a client of an earlier version is answered the
 * same way. Nothing of an agent is held here between two of them.
 */

import type { FastifyInstance } from 'fastify';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { VERSION } from '@recurrsive/core';
import { through } from '@recurrsive/tools';
import { createRemoteServer } from '@recurrsive/tools/mcp';
import { personOf } from '../as-person.js';
import { hasMinRole } from '../middleware/rbac.js';
import { mayComeFrom } from '../origins.js';
import { addressAsked, publicAddress } from '../public-address.js';
import { whereToAsk } from './agents.js';

/** What the server says back, in the protocol's own form. */
interface McpAnswer {
  jsonrpc: '2.0';
  /** Of the message it answers. */
  id?: string | number | null;
  /** What the method gives; the protocol says what each one does. */
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

/** One message of the protocol: a call, something to know, or an answer to what the server asked. */
const MESSAGE = {
  type: 'object',
  required: ['jsonrpc'],
  properties: {
    jsonrpc: { const: '2.0', description: 'The version of JSON-RPC the protocol is written in' },
    id: { anyOf: [{ type: 'string' }, { type: 'number' }], description: 'What the answer will carry, so that it is known for this message\'s; left out where none is expected' },
    method: { type: 'string', description: 'What is asked: `server/discover`, `tools/list`, `tools/call`, `resources/read`, `prompts/get` and the others of the protocol' },
    params: { type: 'object', additionalProperties: true, description: 'What the method takes' },
    result: { type: 'object', additionalProperties: true, description: 'In an answer: what was asked for' },
    error: { type: 'object', additionalProperties: true, description: 'In an answer: why it could not be given' },
  },
} as const;

/** What the protocol reads of a request beside its message. */
const HEADERS = ['mcp-protocol-version', 'mcp-method', 'mcp-name'] as const;

export async function registerMcpRoutes(app: FastifyInstance): Promise<void> {
  app.post('/mcp', {
    // What a tool does asks for its own role, on its own route, and is written in the audit trail there
    config: { access: 'viewer', changes: false },
    schema: { body: MESSAGE },
    // Whoever is not let in is told where to ask
    onSend: async (request, reply) => { if (reply.statusCode === 401) reply.header('WWW-Authenticate', whereToAsk(request)); },
  }, async (request, reply) => {
    // The protocol asks it: a page of another site, opened in somebody's browser, does not speak to a server that browser can reach
    if (!mayComeFrom(request.headers.origin)) return reply.status(403).send({ error: 'Forbidden', message: 'A web page of this address may not connect here: CORS_ORIGIN lists the ones that may.' });

    const agent = typeof request.headers['user-agent'] === 'string' ? ` (${request.headers['user-agent'].slice(0, 100)})` : '';
    const address = addressAsked(request) ?? publicAddress(request);
    const { role, connection } = personOf(app, request, `recurrsive-mcp/${VERSION}${agent}`, address);
    const project = request.projectSelector;

    // Every answer is whole when it is given, so what a client says it takes is not what decides whether it is answered
    const headers: Record<string, string> = { accept: 'application/json, text/event-stream', 'content-type': 'application/json' };
    for (const name of HEADERS) {
      const value = request.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const mcp = createMcpHandler(() => createRemoteServer((needed) => hasMinRole(role, needed)), {
      maxSubscriptions: 0, // nothing is said here unasked, so nobody is kept waiting for it
      onerror: (error) => request.log.debug(`MCP: ${error.message}`),
    });
    try {
      // The connection is that of everything the exchange runs, for the project its address names
      const answer = await through({ ...connection, ...(project ? { project } : {}) }, () =>
        mcp.fetch(new Request(`${address}/mcp`, { method: 'POST', headers }), { parsedBody: request.body }));
      const text = await answer.text();
      if (text === '') return await reply.status(202).send(); // nothing was asked
      // To a client of an earlier version, the answer is an event: the only one there is
      if (answer.headers.get('content-type')?.startsWith('text/event-stream')) return await reply.status(200).type('text/event-stream').send(text);
      const said: McpAnswer = JSON.parse(text);
      if (answer.ok) return await reply.status(200).send(said);
      return answer.status === 404 ? await reply.status(404).send(said) : await reply.status(400).send(said);
    } finally {
      await mcp.close();
    }
  });

  // The other two ways of the transport are of its earlier versions, for sessions and for what a server says unasked: there are none here
  app.route({
    method: ['GET', 'DELETE'], url: '/mcp', config: { access: 'viewer' },
    handler: async (_request, reply) => reply.status(405).header('Allow', 'POST').send({ error: 'Method Not Allowed', message: 'This is a Model Context Protocol server: an agent posts to this address. How to connect one is on https://recurrsive.com/docs/mcp.' }),
  });
}
