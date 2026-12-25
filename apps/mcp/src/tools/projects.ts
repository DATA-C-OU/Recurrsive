/**
 * @module @recurrsive/mcp/tools/projects
 *
 * Projects registered on the Recurrsive server (one per analyzed
 * repository). Server-backed: needs RECURRSIVE_API_URL and credentials.
 *
 * - `list_projects` — every project with where it stands, first the one that needs someone most
 * - `get_project` — one project by ID or slug
 * - `compare_project_health` — projects ranked by their latest health score
 * - `get_analysis_brief` — the model's brief of the selected project's latest analysis
 * - `get_inbox` — what to do now in the selected project, and why
 * - `get_gate` — whether the selected project passes its gate as it stands
 *
 * @packageDocumentation
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { apiGet, apiGetList, apiGetEnvelope, apiErrorResult } from '../api.js';
import type { ProjectRecord, ProjectHealthRow, ServerBrief, ServerGate, ServerInbox } from '../server-types.js';
import { jsonResult } from './result.js';
import { defineTool, onServer } from './define.js';

/**
 * Register the project tools with the MCP server.
 *
 * @param server - The MCP server instance to register tools on.
 */
export function registerProjectTools(server: McpServer): void {
  defineTool(
    server,
    'list_projects',
    onServer('viewer'),
    'List the projects registered on the Recurrsive server (one per analyzed repository), first the one that needs ' +
    'someone most, each with where it stands (`standing`: whether it passes its gate, what it asks in words and counted, ' +
    'and the one thing to do next; null until it has been analyzed), its repository, detected language and frameworks, ' +
    'latest health score and the time of its last analysis.',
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

  defineTool(
    server,
    'get_project',
    onServer('viewer'),
    'Get one project registered on the Recurrsive server by its ID or slug (from list_projects): where it stands ' +
    '(whether it passes its gate, what it asks, what to do next), repository, language, frameworks, latest health score and last analysis time.',
    {
      id: z.string().min(1).describe('The project\'s ID or slug, as list_projects returns them'),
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

  defineTool(
    server,
    'compare_project_health',
    onServer('viewer'),
    'Rank the projects on the Recurrsive server by the health score of their latest analysis (best first; projects ' +
    'not yet analyzed come last with a null score), with the average over the analyzed projects.',
    {},
    async () => {
      try {
        const { data: rows, meta } = await apiGetEnvelope<ProjectHealthRow[]>('/api/v1/projects/compare/health');
        return jsonResult({
          projects: rows,
          total: rows.length,
          analyzed: rows.filter((p) => p.healthScore !== null).length,
          average_health_of_analysed: typeof meta['avgHealth'] === 'number' ? meta['avgHealth'] : null,
        });
      } catch (error) {
        return apiErrorResult(error, 'compare project health');
      }
    },
  );

  defineTool(
    server,
    'get_analysis_brief',
    onServer('viewer'),
    'Read from the Recurrsive server: the brief of the latest analysis of the project RECURRSIVE_PROJECT names (or the server\'s only project): where ' +
    'to start and why, which open opportunities look like noise here, and what drives the health index. Written by a ' +
    'language model from the rule engine\'s numbers and the explanations; it changes no number or rank. Each ' +
    'opportunity it names comes with its current title, rank and status. `brief` is null when the latest analysis has ' +
    'none (explanations off, no model configured on the server, or nothing open).',
    {},
    async () => {
      try {
        const brief = await apiGet<ServerBrief | null>('/api/v1/analysis/brief');
        return jsonResult({ brief });
      } catch (error) {
        return apiErrorResult(error, 'get the analysis brief');
      }
    },
  );

  defineTool(
    server,
    'get_inbox',
    onServer('viewer'),
    'Read from the Recurrsive server: what to do now in the project RECURRSIVE_PROJECT names (or the server\'s only project), and why. ' +
    '`next` is the one thing to do next; `sections` holds every opportunity that asks something, each once, in the first section it fits ' +
    '(came back, fails the gate, needs a decision, accepted, waiting for an analysis), with the decisions recorded on the server applied, ' +
    'then what is for information and what the latest analysis found fixed or gone. What the project\'s Overview shows.',
    {},
    async () => {
      try {
        return jsonResult(await apiGet<ServerInbox>('/api/v1/inbox'));
      } catch (error) {
        return apiErrorResult(error, 'get what to do next');
      }
    },
  );

  defineTool(
    server,
    'get_gate',
    onServer('viewer'),
    'Read from the Recurrsive server: whether the project RECURRSIVE_PROJECT names (or the server\'s only project) passes its gate as it stands. ' +
    'Its open opportunities, with the decisions recorded on the server, are judged by the rules in force at its latest analysis: ' +
    'the project\'s own (gate in its .recurrsive/config.json, read from the analyzed commit) or the defaults (fail on high, warn on medium). ' +
    'Gives the verdict, what fails it and what warns, and why. A verified fix or a recorded decision clears it.',
    {},
    async () => {
      try {
        return jsonResult(await apiGet<ServerGate>('/api/v1/gate'));
      } catch (error) {
        return apiErrorResult(error, 'get the gate');
      }
    },
  );
}
