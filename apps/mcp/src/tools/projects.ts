/**
 * @module @recurrsive/mcp/tools/projects
 *
 * Projects registered on the Recurrsive server (one per analysed
 * repository). Server-backed: needs RECURRSIVE_API_URL and credentials.
 *
 * - `list_projects` — every project with its language, frameworks and latest health score
 * - `get_project` — one project by ID
 * - `compare_project_health` — projects ranked by their latest health score
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiGet, apiGetList, apiGetEnvelope, apiErrorResult } from '../api.js';
import type { ProjectRecord, ProjectHealthRow } from '../server-types.js';
import { jsonResult } from './result.js';

/**
 * Register the project tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerProjectTools(server: McpServer): void {
  server.tool(
    'list_projects',
    'List the projects registered on the Recurrsive server (one per analysed repository), sorted by name, with each ' +
    'project\'s repository, detected language and frameworks, latest health score (null until it has been analysed) ' +
    'and the time of its last analysis.',
    {},
    async () => {
      try {
        const { items, total } = await apiGetList<ProjectRecord>('/api/v1/projects');
        return jsonResult({ projects: items, total });
      } catch (error) {
        return apiErrorResult(error, 'list projects');
      }
    },
  );

  server.tool(
    'get_project',
    'Get one project registered on the Recurrsive server by its ID (from list_projects): repository, language, ' +
    'frameworks, latest health score and last analysis time.',
    {
      id: z.string().min(1).describe('Project ID, as returned by list_projects'),
    },
    async ({ id }) => {
      try {
        const project = await apiGet<ProjectRecord>(`/api/v1/projects/${encodeURIComponent(id)}`);
        return jsonResult(project);
      } catch (error) {
        return apiErrorResult(error, `get project ${id}`);
      }
    },
  );

  server.tool(
    'compare_project_health',
    'Rank the projects on the Recurrsive server by the health score of their latest analysis (best first; projects ' +
    'not yet analysed come last with a null score), with the average over the analysed projects.',
    {},
    async () => {
      try {
        const { data: rows, meta } = await apiGetEnvelope<ProjectHealthRow[]>('/api/v1/projects/compare/health');
        return jsonResult({
          projects: rows,
          total: rows.length,
          analysed: rows.filter((p) => p.healthScore !== null).length,
          average_health_of_analysed: typeof meta['avgHealth'] === 'number' ? meta['avgHealth'] : null,
        });
      } catch (error) {
        return apiErrorResult(error, 'compare project health');
      }
    },
  );
}
