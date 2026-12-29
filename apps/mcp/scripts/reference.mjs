/**
 * What this server offers, as a client is told it: every tool with where it
 * works, what it does there and what it takes, every resource and every
 * prompt. It asks the built server itself, over the protocol, so nothing is
 * written a second time. The website prints it
 * (`apps/website/scripts/references.mjs`; a test compares the published copy).
 */

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { schemaFields } from '#core';
import { ROLE, WHERE } from '#tools/mcp';
import { createServer } from '../dist/server.js';
import { PRODUCT } from '../../../packages/core/src/product.ts';

/** Everything the server offers, asked of it over the protocol. */
export async function buildReference() {
  const [toServer, toClient] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: `${PRODUCT.id}-reference`, version: '1.0.0' });
  await Promise.all([createServer(() => true).connect(toServer), client.connect(toClient)]);
  try {
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    const { resourceTemplates } = await client.listResourceTemplates();
    const { prompts } = await client.listPrompts();
    return {
      tools: tools.map((t) => ({
        name: t.name,
        says: t.description ?? '',
        /** `this machine` (the engine in the MCP process) or `server` (the server's API). */
        where: String(t._meta?.[WHERE] ?? ''),
        /** The role its caller needs on the server. */
        ...(t._meta?.[ROLE] ? { role: String(t._meta[ROLE]) } : {}),
        does: t.annotations?.readOnlyHint ? 'reads' : t.annotations?.destructiveHint ? 'removes' : 'writes',
        takes: schemaFields(t.inputSchema),
      })),
      // An address with a part to fill in is one entry, as it is to whoever reads of it
      resources: [...resources, ...resourceTemplates.map((t) => ({ ...t, uri: t.uriTemplate }))].map((r) => ({ uri: r.uri, says: r.description ?? '' })),
      prompts: prompts.map((p) => ({
        name: p.name,
        says: p.description ?? '',
        takes: (p.arguments ?? []).map((a) => ({ name: a.name, takes: 'text', required: a.required ?? false, ...(a.description ? { says: a.description } : {}) })),
      })),
    };
  } finally {
    await client.close();
  }
}
