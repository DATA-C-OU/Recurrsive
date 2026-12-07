/**
 * @module @recurrsive/mcp/tools/batch
 *
 * Batch analysis on the Recurrsive server. Server-backed: needs
 * RECURRSIVE_API_URL and an analyst's (or admin's) credentials.
 *
 * - `start_batch_analysis` — analyse up to 10 directories on the server, one after another
 * - `get_batch_status` — the status of a batch and of each of its projects
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiGet, apiPost, apiErrorResult } from '../api.js';
import { jsonResult } from './result.js';

/**
 * Register the batch analysis tools on the MCP server.
 *
 * @param server - The MCP server instance.
 */
export function registerBatchTools(server: McpServer): void {
  server.tool(
    'start_batch_analysis',
    'Start a batch analysis on the Recurrsive server: up to 10 directories on the server\'s own file system, ' +
    'analysed one after another. Each path must be under a directory the server allows (RECURRSIVE_ALLOWED_PATHS); ' +
    'a path that is not fails with the reason. Each path becomes its own project, with its own results and history; ' +
    'the other server tools read the project RECURRSIVE_PROJECT names (needed once the server has several). ' +
    'Returns the batch ID for get_batch_status.',
    {
      projects: z
        .array(z.string().min(1).describe('Absolute path of a project directory on the server'))
        .min(1)
        .max(10)
        .describe('Project directories to analyse, in order (at most 10)'),
    },
    async ({ projects }) => {
      try {
        const batch = await apiPost<unknown>('/api/v1/batch/analyze', { projects });
        return jsonResult(batch);
      } catch (error) {
        return apiErrorResult(error, 'start the batch analysis');
      }
    },
  );

  server.tool(
    'get_batch_status',
    'Get a batch analysis from the Recurrsive server: its status (pending, running, completed, partial or failed) ' +
    'and each project\'s status, start and end times and error.',
    {
      batch_id: z.string().min(1).describe('Batch ID returned by start_batch_analysis, e.g. batch_000001'),
    },
    async ({ batch_id }) => {
      try {
        const batch = await apiGet<unknown>(`/api/v1/batch/status/${encodeURIComponent(batch_id)}`);
        return jsonResult(batch);
      } catch (error) {
        return apiErrorResult(error, `get batch ${batch_id}`);
      }
    },
  );
}
