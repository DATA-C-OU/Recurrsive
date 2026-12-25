/**
 * @module @recurrsive/mcp/tools
 *
 * Barrel export for MCP tool registrations.
 *
 * Two kinds of tools:
 * - **Local** (analyze, inspect, governance): run the analysis engine in this
 *   process on a directory of this machine (`analyze_project` first).
 * - **Server-backed** (projects, opportunities and decisions, timeline, search,
 *   export, analysis, webhooks, audit): read or change a Recurrsive server's data through its API
 *   (`RECURRSIVE_API_URL` and `RECURRSIVE_API_KEY`).
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAnalyzeTools } from './analyze.js';
import { registerInspectTools } from './inspect.js';
import { registerGovernanceTools } from './governance.js';
import { registerProjectTools } from './projects.js';
import { registerDecisionTools } from './decisions.js';
import { registerTimelineTools } from './timeline.js';
import { registerSearchTools } from './search.js';
import { registerExportTools } from './export.js';
import { registerServerAnalysisTools } from './server-analysis.js';
import { registerWebhookTools } from './webhooks.js';

/**
 * Register all MCP tools with the server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerTools(server: McpServer): void {
  // Local: the engine in this process
  registerAnalyzeTools(server);
  registerInspectTools(server);
  registerGovernanceTools(server);
  // Server-backed: the Recurrsive server's API
  registerProjectTools(server);
  registerDecisionTools(server);
  registerTimelineTools(server);
  registerSearchTools(server);
  registerExportTools(server);
  registerServerAnalysisTools(server);
  registerWebhookTools(server);
}
