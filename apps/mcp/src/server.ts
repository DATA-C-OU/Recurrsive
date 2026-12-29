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
import { connectionFrom, hasOwnKey } from '@recurrsive/client';
import { VERSION } from '@recurrsive/core';
import { askThrough, type ToolRole } from '@recurrsive/tools';
import { CAPABILITIES, INSTRUCTIONS, registerPrompts } from '@recurrsive/tools/mcp';
import { registerTools } from './tools/index.js';
import { registerResources } from './resources/index.js';
import { state } from './state.js';

// ---------------------------------------------------------------------------
// Server Factory
// ---------------------------------------------------------------------------

// Everything here is asked for the person whose computer this is
askThrough(() => connectionFrom({ program: 'recurrsive-mcp' }));

/** What an agent is told of the tools of this machine, before what it is told of a server's. */
const HERE = `These tools work in two places, and a name says which: one that ends in _here works on a directory of this machine and needs no server, and the same name without it asks a server the same question. Here: what_next_here says what to do and get_opportunity_here gives it; the first question analyzes the repository you are in, and analyze_here does it again once the code has changed, or for another directory. check_change_here says after an edit what the change introduces and fixes, and whether it passes the gate. The others ask the Recurrsive server your person is signed in to on this computer, where a team keeps its projects and its decisions: left out, \`project\` is that of the repository you are in. Where they are signed in to none, work here.`;

/**
 * Create a configured MCP server with all tools, resources, and prompts
 * registered.
 *
 * The server exposes:
 * - **Local tools** that run the analysis engine in this process on a
 *   directory of this machine: the repository they are started in, analyzed
 *   on the first question, or another given to `analyze_here`
 * - **Server-backed tools** that read or change a Recurrsive server's data
 *   through its API (projects, timeline, search, reports, analyses, webhooks,
 *   audit log, secret metadata), as whoever `recurrsive login` signed in on
 *   this computer, or with a key in `RECURRSIVE_API_KEY`
 * - **Resources** for the local analysis (health, top opportunities, the
 *   gate, graph) and the server (its projects, each one's summary and timeline, webhooks, status)
 * - **Prompts** a person starts by name: fix what comes first, where the
 *   project stands, review my change
 *
 * @param may - Which roles' tools of a Recurrsive server are offered. Those
 *   that administer it are left out unless the program was given a key: what a
 *   person signed in with for themselves lets their agent read and decide.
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
export function createServer(may: (role: ToolRole) => boolean = (role) => role !== 'admin' || hasOwnKey()): McpServer {
  const server = new McpServer({
    name: 'recurrsive',
    version: VERSION,
    description:
      'Recurrsive: analyze a repository into a knowledge graph, evidence-backed ' +
      'findings and ranked improvement opportunities, locally or on a Recurrsive server.',
  }, { instructions: `${HERE}\n\n${INSTRUCTIONS}`, capabilities: CAPABILITIES });

  registerTools(server, may);
  registerResources(server, may);
  registerPrompts(server, { here: true, may });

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

  serveStdio(() => createServer(), { onerror: (error) => process.stderr.write(`[recurrsive-mcp] ${error.message}\n`) });
}
