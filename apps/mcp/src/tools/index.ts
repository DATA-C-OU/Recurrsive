/**
 * @module @recurrsive/mcp/tools
 *
 * Barrel export for MCP tool registrations.
 *
 * Two kinds of tools:
 * - **Local** (analyze, inspect, governance): run the analysis engine in this
 *   process on a directory of this machine (`analyze_project` first).
 * - **The server's** (`@recurrsive/tools`: projects, opportunities and
 *   decisions, timeline, search, export, analysis, webhooks, audit): read or
 *   change a Recurrsive server's data through its API (`RECURRSIVE_API_URL`
 *   and `RECURRSIVE_API_KEY`).
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerServerTools } from '@recurrsive/tools';
import { registerAnalyzeTools } from './analyze.js';
import { registerInspectTools } from './inspect.js';
import { registerGovernanceTools } from './governance.js';
import { toolboxOf } from './toolbox.js';

/**
 * Register all MCP tools with the server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerTools(server: McpServer): void {
  const box = toolboxOf(server);
  // Local: the engine in this process
  registerAnalyzeTools(box);
  registerInspectTools(box);
  registerGovernanceTools(box);
  // The Recurrsive server's, through its API
  registerServerTools(box);
}
