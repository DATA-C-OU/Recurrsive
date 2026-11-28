/**
 * @module @recurrsive/mcp/tools/secrets
 *
 * Secret metadata on the Recurrsive server (enterprise routes, admin only).
 * Server-backed: needs RECURRSIVE_API_URL and an admin's credentials.
 *
 * - `list_secrets` — names and metadata of the stored secrets, never their values
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { apiGetList, apiErrorResult } from '../api.js';
import { jsonResult } from './result.js';

/**
 * Register the secret tools on the MCP server.
 *
 * @param server - The MCP server instance.
 */
export function registerSecretTools(server: McpServer): void {
  server.tool(
    'list_secrets',
    'List the secrets stored on the Recurrsive server: key, description, backend label, version, tags, rotation ' +
    'interval, last rotation and expiry. The server never returns secret values. Requires an admin\'s credentials ' +
    'and a server with the enterprise routes enabled.',
    {},
    async () => {
      try {
        const { items, total } = await apiGetList<Record<string, unknown>>('/api/v1/secrets');
        return jsonResult({ secrets: items, total });
      } catch (error) {
        return apiErrorResult(error, 'list secrets');
      }
    },
  );
}
