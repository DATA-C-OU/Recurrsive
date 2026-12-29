/**
 * @module @recurrsive/mcp/tools
 *
 * Barrel export for MCP tool registrations.
 *
 * Two kinds of tools:
 * - **Local** (analyze, inspect, governance): run the analysis engine in this
 *   process on a directory of this machine: the repository they are started
 *   in, analyzed on the first question, or another given to `analyze_here`.
 * - **The server's** (`@recurrsive/tools`: projects, opportunities and
 *   decisions, timeline, search, export, analysis, webhooks, audit): read or
 *   change a Recurrsive server's data through its API, as whoever is signed
 *   in on this computer or with the key the program was given.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { registerServerTools, type ToolRole } from '@recurrsive/tools';
import { registerAnalyzeTools } from './analyze.js';
import { registerInspectTools } from './inspect.js';
import { registerGovernanceTools } from './governance.js';
import { toolboxOf } from '@recurrsive/tools/mcp';

/**
 * Register all MCP tools with the server.
 *
 * @param server - The MCP server instance to register tools on.
 * @param may - Which roles' tools of the Recurrsive server are offered.
 */
export function registerTools(server: McpServer, may: (role: ToolRole) => boolean): void {
  const box = toolboxOf(server);
  // Local: the engine in this process
  registerAnalyzeTools(box);
  registerInspectTools(box);
  registerGovernanceTools(box);
  // The Recurrsive server's, through its API
  registerServerTools(box, may);
}
