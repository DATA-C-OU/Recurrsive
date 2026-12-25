/**
 * @module @recurrsive/mcp/tools/server-analysis
 *
 * Analysis on the Recurrsive server. Server-backed: needs
 * RECURRSIVE_API_URL and an analyst's (or admin's) credentials to start one.
 *
 * - `start_analysis` — analyze the project the tools read again (after a fix was pushed), or another, or a repository that is no project yet
 * - `get_analysis_status` — how far that analysis is, and whether it waits its turn
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiGet, apiPost, apiErrorResult } from '../api.js';
import { jsonResult } from './result.js';
import { defineTool, onServer } from './define.js';

/** The request that analyzes what a caller named: a project there by its slug or id; a git URL, or a directory of the server, by its address. */
function requestFor(target: string | undefined): { path: string; body: { gitUrl?: string; path?: string } } {
  if (target === undefined) return { path: '/api/v1/analyze', body: {} };
  const address = /^(https?|ssh|git):\/\/|^git@/i.test(target) ? { gitUrl: target } : /^([/\\]|[a-z]:[/\\])/i.test(target) ? { path: target } : null;
  // An address names no project: said empty, so that the project the tools read is not named beside it
  return address ? { path: '/api/v1/analyze?project=', body: address } : { path: `/api/v1/analyze?project=${encodeURIComponent(target)}`, body: {} };
}

/**
 * Register the tools that analyze on the server.
 *
 * @param server - The MCP server instance.
 */
export function registerServerAnalysisTools(server: McpServer): void {
  defineTool(
    server,
    'start_analysis',
    onServer('analyst', 'writes'),
    'Ask the Recurrsive server to analyze again the project RECURRSIVE_PROJECT names (or its only project), at the ' +
    'repository and branch that project has: after a fix was pushed, so that the next read shows it verified. ' +
    'Answers at once: the analysis has started, or waits its turn behind others. get_analysis_status says how far it ' +
    'is; the other server tools read its results once it is complete. It changes nothing in the repository. ' +
    'Requires an analyst\'s or admin\'s API key. `target` names another project, or a repository that is no project yet, which becomes one. ' +
    'For several, ask for each: they run one after another.',
    {
      target: z
        .string()
        .min(1)
        .max(4096)
        .optional()
        .describe('What to analyze when it is not the project the tools read: a project\'s slug or ID (from list_projects), a git URL, or an absolute directory on the server (under its RECURRSIVE_ALLOWED_PATHS)'),
      include_reasoning: z
        .boolean()
        .optional()
        .describe('Whether the server\'s model explains the open opportunities (it costs; refused while the server\'s analysis setting is off, unless an admin asks). Left out, the server\'s setting decides.'),
    },
    async ({ target, include_reasoning }) => {
      try {
        const { path, body } = requestFor(target);
        const asked = await apiPost<unknown>(path, { ...body, ...(include_reasoning === undefined ? {} : { include_reasoning }) });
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
    'Get from the Recurrsive server how far the analysis of the project RECURRSIVE_PROJECT names (or its only project, or `project`) is: ' +
    'whether it waits its turn and how many analyses run before it (`waiting`), its phase (idle, the steps of a run, complete or error), ' +
    'progress and error, and what the server is analyzing now. From start_analysis on, this is that analysis\'s status: it is over ' +
    'when `waiting` is null and the phase is complete (read the results) or error (`error` says why).',
    {
      project: z.string().min(1).optional().describe('Another project, by its slug or ID: the one start_analysis answered with'),
    },
    async ({ project }) => {
      try {
        return jsonResult(await apiGet<unknown>(`/api/v1/analysis/status${project ? `?project=${encodeURIComponent(project)}` : ''}`));
      } catch (error) {
        return apiErrorResult(error, 'get the analysis status');
      }
    },
  );
}
