/**
 * @module @recurrsive/mcp/server
 *
 * MCP server setup and lifecycle management.
 *
 * Creates a Model Context Protocol server that exposes Recurrsive's
 * analysis capabilities to AI coding assistants like Claude, Cursor,
 * and Copilot.
 *
 * @packageDocumentation
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { VERSION } from '@recurrsive/core';
import { registerTools } from './tools/index.js';
import { registerResources } from './resources/index.js';
import { registerPrompts } from './prompts/index.js';
import { state } from './state.js';

// ---------------------------------------------------------------------------
// Server Factory
// ---------------------------------------------------------------------------

/**
 * Create a configured MCP server with all tools, resources, and prompts
 * registered.
 *
 * The server exposes:
 * - **Local tools** that run the analysis engine in this process on a
 *   directory of this machine (`analyze_project` first), and the graph,
 *   findings, opportunities, health and policy tools that read that run
 * - **Server-backed tools** that read or change a Recurrsive server's data
 *   through its API (projects, timeline, search, reports, batches, webhooks,
 *   audit log, secret metadata), configured with `RECURRSIVE_API_URL` and
 *   `RECURRSIVE_API_KEY`
 * - **Resources** for the local analysis (health, top opportunities, graph,
 *   policies) and the server (projects, timeline, analytics, webhooks, status)
 * - **Prompts** that guide report interpretation, assessments, planning and
 *   reviews with those tools
 *
 * @returns A fully configured MCP server instance.
 *
 * @example
 * ```ts
 * import { createServer } from '@recurrsive/mcp';
 * import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
 *
 * const server = createServer();
 * const transport = new StdioServerTransport();
 * await server.connect(transport);
 * ```
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: 'recurrsive',
    version: VERSION,
    description:
      'Recurrsive: analyse a repository into a knowledge graph, evidence-backed ' +
      'findings and ranked improvement opportunities, locally or on a Recurrsive server.',
  });

  registerTools(server);
  registerResources(server);
  registerPrompts(server);

  return server;
}

// ---------------------------------------------------------------------------
// Server Lifecycle
// ---------------------------------------------------------------------------

/**
 * Create and start the MCP server on a stdio transport.
 *
 * This is the primary entry point for the `recurrsive-mcp` binary.
 * The server communicates with the AI assistant over stdin/stdout
 * using the Model Context Protocol.
 *
 * @throws {Error} If the transport connection fails.
 *
 * @example
 * ```ts
 * import { startServer } from '@recurrsive/mcp';
 * await startServer();
 * ```
 */
export async function startServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();

  // Clean up state on process exit
  const cleanup = async (): Promise<void> => {
    await state.dispose();
  };

  process.on('SIGINT', () => {
    void cleanup().then(() => process.exit(0)).catch(() => process.exit(1));
  });
  process.on('SIGTERM', () => {
    void cleanup().then(() => process.exit(0)).catch(() => process.exit(1));
  });

  await server.connect(transport);
}
