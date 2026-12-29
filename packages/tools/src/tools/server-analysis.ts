/**
 * Analysis on the server.
 *
 * - `start_analysis` — analyze a project again (after a fix was pushed), or a repository that is no project yet
 * - `get_analysis_status` — how far that analysis is, and whether it waits its turn
 */

import { z } from 'zod';
import { apiGet, apiPost, apiErrorResult } from '../api.js';
import { about } from '../connection.js';
import { errorResult, jsonResult } from './result.js';
import { defineTool, ofProject, onServer, PROJECT, type Toolbox } from './define.js';
import { PRODUCT } from '#core';

const isUrl = (repository: string): boolean => /^(https?|ssh|git):\/\/|^git@/i.test(repository);

/**
 * Put the tools that analyze on the server in a box.
 *
 * @param box - Where they are put.
 */
export function registerServerAnalysisTools(box: Toolbox): void {
  defineTool(
    box,
    'start_analysis',
    onServer('analyst', 'writes'),
    `Ask the ${PRODUCT.name} server to analyze a project again, at the repository and branch that project has: after a fix ` +
    'was pushed, so that the next read shows it verified. Answers at once: the analysis has started, or waits its turn ' +
    'behind others. get_analysis_status says how far it is; the other tools read its results once it is complete. It ' +
    'changes nothing in the repository. `repository`, in place of a project, is one the server has not analyzed yet, which ' +
    'becomes a project. For several, ask for each: they run one after another.',
    {
      project: PROJECT,
      repository: z
        .string()
        .regex(/^(https?|ssh|git):\/\/|^git@|^[/\\]|^[a-z]:[/\\]/i, 'a git URL or an absolute directory; a project of the server goes in `project`')
        .max(4096)
        .optional()
        .describe(`A repository that is no project yet: a git URL, or an absolute directory on the server (under its ${PRODUCT.setting('ALLOWED_PATHS')})`),
      include_reasoning: z
        .boolean()
        .optional()
        .describe('Whether the server\'s model explains the open opportunities (it costs; refused while the server\'s analysis setting is off, unless an admin asks). Left out, the server\'s setting decides.'),
    },
    async ({ project, repository, include_reasoning }) => {
      if (project !== undefined && repository !== undefined) return errorResult('Name a project to analyze again, or a repository that is none yet, not both.');
      const asked = { ...(repository === undefined ? {} : isUrl(repository) ? { gitUrl: repository } : { path: repository }), ...(include_reasoning === undefined ? {} : { include_reasoning }) };
      try {
        // A repository names no project: said empty, so that the project the connection is for is not named beside it
        return jsonResult(await about(project, () => apiPost<unknown>(repository === undefined ? '/api/v1/analyze' : '/api/v1/analyze?project=', asked)));
      } catch (error) {
        return about(project, () => Promise.resolve(apiErrorResult(error, 'start the analysis')));
      }
    },
    ({ project, repository }) => (repository ? `Analyze ${repository}` : `Analyze ${project ?? 'the project'} again`),
  );

  defineTool(
    box,
    'get_analysis_status',
    ofProject('viewer'),
    `Get from the ${PRODUCT.name} server how far the analysis of a project is: whether it waits its turn and how many ` +
    'analyses run before it (`waiting`), its phase (idle, the steps of a run, complete or error), progress and error, and ' +
    'what the server is analyzing now. From start_analysis on, this is that analysis\'s status (`project` is the one it ' +
    'answered with): it is over when `waiting` is null and the phase is complete (read the results) or error (`error` says why).',
    {},
    async () => {
      try {
        return jsonResult(await apiGet<unknown>('/api/v1/analysis/status'));
      } catch (error) {
        return apiErrorResult(error, 'get the analysis status');
      }
    },
    () => 'How far the analysis is',
  );
}
