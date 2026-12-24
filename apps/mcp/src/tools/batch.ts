/**
 * @module @recurrsive/mcp/tools/batch
 *
 * Analysis on the Recurrsive server. Server-backed: needs
 * RECURRSIVE_API_URL and an analyst's (or admin's) credentials to start one.
 *
 * - `start_analysis` — analyze the project the tools read again (after a fix was pushed)
 * - `get_analysis_status` — how far that analysis is, and whether it waits its turn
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
    'start_analysis',
    onServer('analyst', 'writes'),
    'Ask the Recurrsive server to analyze again the project RECURRSIVE_PROJECT names (or its only project), at the ' +
    'repository and branch that project has: after a fix was pushed, so that the next read shows it verified. ' +
    'Answers at once: the analysis has started, or waits its turn behind others. get_analysis_status says how far it ' +
    'is; the other server tools read its results once it is complete. It changes nothing in the repository. ' +
    'Requires an analyst\'s or admin\'s API key. For a repository that is no project yet, or several at once, use start_batch_analysis.',
    {
      include_reasoning: z
        .boolean()
        .optional()
        .describe('Whether the server\'s model explains the open opportunities (it costs; refused while the server\'s analysis setting is off, unless an admin asks). Left out, the server\'s setting decides.'),
    },
    async ({ include_reasoning }) => {
      try {
        const asked = await apiPost<unknown>('/api/v1/analyze', include_reasoning === undefined ? {} : { include_reasoning });
        return jsonResult(asked);
      } catch (error) {
        return apiErrorResult(error, 'start the analysis');
      }
    },
  );

  defineTool(
    server,
    'get_analysis_status',
    onServer('viewer'),
    'Get from the Recurrsive server how far the analysis of the project RECURRSIVE_PROJECT names (or its only project) is: ' +
    'whether it waits its turn and how many analyses run before it (`waiting`), its phase (idle, the steps of a run, complete or error), ' +
    'progress and error, and what the server is analyzing now. From start_analysis on, this is that analysis\'s status: it is over ' +
    'when `waiting` is null and the phase is complete (read the results) or error (`error` says why).',
    {},
    async () => {
      try {
        return jsonResult(await apiGet<unknown>('/api/v1/analysis/status'));
      } catch (error) {
        return apiErrorResult(error, 'get the analysis status');
      }
    },
  );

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
