/**
 * @module @recurrsive/mcp/resources
 *
 * Barrel export for MCP resource registrations.
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { registerReportResources } from './reports.js';
import { registerServerResources } from '@recurrsive/tools/mcp';

/**
 * Register all MCP resources with the server.
 *
 * @param server - The MCP server instance to register resources on.
 */
export function registerResources(server: McpServer): void {
  registerReportResources(server);
  registerServerResources(server);
}

