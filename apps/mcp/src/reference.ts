/**
 * @module @recurrsive/mcp/reference
 *
 * What this server offers, as a client is told it: every tool with where it
 * works, what it does there and what it takes, every resource and every
 * prompt. It asks the server itself, over the protocol, so nothing is written
 * a second time. The website prints it (`apps/website/scripts/references.mjs`;
 * a test compares the published copy).
 *
 * @packageDocumentation
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { schemaFields, type SchemaField } from '@recurrsive/core';
import { createServer } from './server.js';
import { ROLE, WHERE } from './tools/toolbox.js';

/** A tool, as a client is told of it. */
export interface ToolReference {
  readonly name: string;
  readonly says: string;
  /** `this machine` (the engine in the MCP process) or `server` (the Recurrsive server's API). */
  readonly where: string;
  /** The role its caller needs on the server. */
  readonly role?: string;
  /** Whether it only reads, changes something, or can remove something. */
  readonly does: 'reads' | 'writes' | 'removes';
  readonly takes: SchemaField[];
}

export interface McpReference {
  readonly tools: ToolReference[];
  readonly resources: ReadonlyArray<{ uri: string; says: string }>;
  readonly prompts: ReadonlyArray<{ name: string; says: string; takes: SchemaField[] }>;
}

/** Everything the server offers, asked of it over the protocol. */
export async function buildReference(): Promise<McpReference> {
  const [toServer, toClient] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'recurrsive-reference', version: '1.0.0' });
  await Promise.all([createServer().connect(toServer), client.connect(toClient)]);
  try {
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    const { prompts } = await client.listPrompts();
    return {
      tools: tools.map((t) => ({
        name: t.name,
        says: t.description ?? '',
        where: String(t._meta?.[WHERE] ?? ''),
        ...(t._meta?.[ROLE] ? { role: String(t._meta[ROLE]) } : {}),
        does: t.annotations?.readOnlyHint ? 'reads' : t.annotations?.destructiveHint ? 'removes' : 'writes',
        takes: schemaFields(t.inputSchema),
      })),
      resources: resources.map((r) => ({ uri: r.uri, says: r.description ?? '' })),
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
