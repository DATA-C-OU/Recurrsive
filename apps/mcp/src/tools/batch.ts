/**
 * @module @recurrsive/mcp/tools/batch
 *
 * Batch analysis on the Recurrsive server. Server-backed: needs
 * RECURRSIVE_API_URL and an analyst's (or admin's) credentials.
 *
 * - `start_batch_analysis` — analyze up to 10 projects (a project there, a git URL or a server directory), one after another
 * - `get_batch_status` — the status of a batch and of each of its projects
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiGet, apiPost, apiErrorResult } from '../api.js';
import { jsonResult } from './result.js';
import { defineTool, onServer } from './define.js';

/**
 * Register the batch analysis tools on the MCP server.
 *
 * @param server - The MCP server instance.
 */
export function registerBatchTools(server: McpServer): void {
  defineTool(
    server,
    'start_batch_analysis',
    onServer('analyst', 'writes'),
    'Start a batch analysis on the Recurrsive server: up to 10 projects analyzed one after another. Each entry ' +
    'names a project on the server (its slug or ID), a git URL, or a directory on the server\'s own file system ' +
    '(under RECURRSIVE_ALLOWED_PATHS). A git URL or directory that is not a project yet becomes one, with its own ' +
    'results and history; the other server tools read the project RECURRSIVE_PROJECT names (needed once the server ' +
    'has several). Requires an analyst\'s or admin\'s API key. Returns the batch for get_batch_status.',
    {
      projects: z
        .array(z.string().min(1).describe('A project\'s slug or ID, a git URL, or an absolute directory on the server'))
        .min(1)
        .max(10)
        .describe('What to analyze, in order (at most 10)'),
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

  defineTool(
    server,
    'get_batch_status',
    onServer('viewer'),
    'Get a batch analysis from the Recurrsive server: its status (pending, running, completed, partial or failed) ' +
    'and for each entry: what was asked for, the project it is on the server, its status, start and end times, ' +
    'the findings and opportunities its analysis found, and its error if it failed.',
    {
      batch_id: z.string().min(1).describe('The batch_id start_batch_analysis returned'),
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
