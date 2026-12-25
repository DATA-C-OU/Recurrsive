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

import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { VERSION } from '@recurrsive/core';
import { CAPABILITIES, INSTRUCTIONS, registerPrompts } from '@recurrsive/tools/mcp';
import { registerTools } from './tools/index.js';
import { registerResources } from './resources/index.js';
import { state } from './state.js';

// ---------------------------------------------------------------------------
// Server Factory
// ---------------------------------------------------------------------------

/** What an agent is told of the tools of this machine, before what it is told of a server's. */
const HERE = `These tools work in two places. Those that analyze a directory of this machine need no server: analyze_project first, then what_next says what to do and get_opportunity_detail gives it; check_change says after an edit what the change introduces and fixes, and whether it passes the gate. The others ask the Recurrsive server that RECURRSIVE_API_URL names, where a team keeps its projects and its decisions; when none is set, work here.`;

/**
 * Create a configured MCP server with all tools, resources, and prompts
 * registered.
 *
 * The server exposes:
 * - **Local tools** that run the analysis engine in this process on a
 *   directory of this machine (`analyze_project` first), and the graph,
 *   findings, opportunities, health and gate tools that read that run
 * - **Server-backed tools** that read or change a Recurrsive server's data
 *   through its API (projects, timeline, search, reports, analyses, webhooks,
 *   audit log, secret metadata), configured with `RECURRSIVE_API_URL` and
 *   `RECURRSIVE_API_KEY`
 * - **Resources** for the local analysis (health, top opportunities, the
 *   gate, graph) and the server (its projects, each one's summary and timeline, webhooks, status)
 * - **Prompts** a person starts by name: fix what comes first, where the
 *   project stands, review my change
 *
 * @returns A fully configured MCP server instance.
 *
 * @example
 * ```ts
 * import { createServer } from '@recurrsive/mcp';
 * import { serveStdio } from '@modelcontextprotocol/server/stdio';
 *
 * serveStdio(createServer);
 * ```
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: 'recurrsive',
    version: VERSION,
    description:
      'Recurrsive: analyze a repository into a knowledge graph, evidence-backed ' +
      'findings and ranked improvement opportunities, locally or on a Recurrsive server.',
  }, { instructions: `${HERE}\n\n${INSTRUCTIONS}`, capabilities: CAPABILITIES });

  registerTools(server);
  registerResources(server);
  registerPrompts(server, { here: true, may: () => true });

  return server;
}

// ---------------------------------------------------------------------------
// Server Lifecycle
// ---------------------------------------------------------------------------

/**
 * Start the MCP server on this process's standard input and output, for a
 * client of any version of the protocol: the first thing it says tells which.
 *
 * This is the primary entry point for the `recurrsive-mcp` binary.
 * The server communicates with the AI assistant over stdin/stdout
 * using the Model Context Protocol.
 *
 * @example
 * ```ts
 * import { startServer } from '@recurrsive/mcp';
 * startServer();
 * ```
 */
export function startServer(): void {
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

  serveStdio(createServer, { onerror: (error) => process.stderr.write(`[recurrsive-mcp] ${error.message}\n`) });
}
