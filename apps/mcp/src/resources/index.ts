/**
 * @module @recurrsive/mcp/resources
 *
 * Barrel export for MCP resource registrations.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { registerReportResources } from './reports.js';
import type { ToolRole } from '@recurrsive/tools';
import { registerServerResources } from '@recurrsive/tools/mcp';

/**
 * Register all MCP resources with the server.
 *
 * @param server - The MCP server instance to register resources on.
 * @param may - Which roles' resources of the Recurrsive server are offered.
 */
export function registerResources(server: McpServer, may: (role: ToolRole) => boolean): void {
  registerReportResources(server);
  registerServerResources(server, may);
}

