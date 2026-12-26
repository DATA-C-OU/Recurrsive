/**
 * @module @recurrsive/server/routes/analysis
 *
 * Analysis trigger, status, and history routes.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { rankingOf } from '@recurrsive/opportunities';
import { plural, type OpportunityStatus } from '@recurrsive/core';
import { projects, projectState } from '../project-states.js';
import { findProject, projectOfRepository, type ProjectRecord } from '../project-records.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { reasoningRequestRefusal } from '../analysis-settings.js';
import type { AnalysisStatus, ServerState } from '../state.js';

interface AnalyzeBody {
  path?: string;
  gitUrl?: string;
  branch?: string;
  analyzers?: string[];
  include_reasoning?: boolean;
}

/** A project's analysis status as every route gives it: its own phase, progress and error, and its place among the server's. */
interface ProjectAnalysisStatus extends AnalysisStatus {
  project_id: string | null;
  /** While an analysis of it waits for its turn: how many run before it. */
  waiting: { ahead: number } | null;
  /** What the server analyzes now, whichever project that is of. */
  running: ReturnType<typeof projects.runningAnalysis>;
  /** How many analyses the server has queued, of any project. */
  queued: number;
}

function statusOf(state: ServerState, project: Pick<ProjectRecord, 'id' | 'repository' | 'branch'> | null): ProjectAnalysisStatus {
  const ahead = project ? projects.aheadOf(project) : null;
  return {
    ...state.getAnalysisStatus(),
    project_id: state.getProjectId() ?? project?.id ?? null,
    waiting: ahead === null ? null : { ahead },
    running: projects.runningAnalysis(),
    queued: projects.queued(),
  };
}

/** An opportunity the brief names, as it is now, and what the brief says of it. */
interface BriefedOpportunity { opportunity_id: string; why: string; title: string; status: OpportunityStatus; rank: number | null }

/** "2 analyses run before it", "it is next". */
const placeInLine = (ahead: number): string => (ahead === 0 ? 'it is next' : `${plural(ahead, 'analysis runs', 'analyses run')} before it`);

/**
 * Register analysis management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerAnalysisRoutes(app: FastifyInstance): Promise<void> {
  /**
   * POST /api/v1/analyze
   *
   * Analyze a project this server has, named as every route names one
   * (`?project=<id or slug>`; a server with one project needs no name), at the
   * address and branch it has. Or a git URL (cloned with the host's stored
   * token when it has one) or an allowed local path, which becomes a project
   * when it is not one yet. Answers 202 with the project it belongs to:
   * once the analysis has started, or, while another runs or waits, once it
   * has its place in the line (`status.waiting.ahead` analyses run before
   * it). Progress comes over WebSocket and
   * GET /api/v1/analysis/status?project=<id>. Asked again for the project
   * being analyzed now, it answers 409. `include_reasoning: true` spends on the model:
   * it is refused (403) while the analysis setting `enable_reasoning` is off,
   * unless an admin asks; `false` is always accepted.
   */
  app.post<{ Body: AnalyzeBody | undefined }>('/api/v1/analyze', {
    // A request that only names its project sends no body: it is read as one that says nothing more
    preValidation: async (request) => { request.body ??= {}; },
    preHandler: [authMiddleware],
    schema: {
      // Unknown fields are refused, not ignored: a misspelled option (includeReasoning) must not silently do nothing
      body: {
        type: 'object', additionalProperties: false,
        properties: {
          path: { type: 'string', minLength: 1, maxLength: 4096, description: 'A directory of the server, under those it is allowed to read' },
          gitUrl: { type: 'string', minLength: 1, maxLength: 2048, description: 'The repository’s address, without credentials' },
          branch: { type: 'string', minLength: 1, maxLength: 255, description: 'The branch to analyze: the repository’s default one when not given' },
          analyzers: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, maxItems: 50, description: 'The analyzers to run: those in the settings when not given' },
          include_reasoning: { type: 'boolean', description: 'Explain every open opportunity with the configured model, reusing explanations whose input is unchanged (default: the project’s own choice, then the analysis setting enable_reasoning). true is refused (403) where those are off, unless an admin asks' },
        },
      },
    },
  }, async (request, reply) => {
    const { path, gitUrl, branch, analyzers, include_reasoning } = request.body ?? {};
    // A branch is part of an address: a project, or a directory, is analyzed as it is
    if (branch && !gitUrl) return reply.status(400).send({ error: 'Bad Request', message: '"branch" goes with "gitUrl": a project is analyzed on the branch it has, and a path as it is.' });
    const its = request.projectSelector ? await findProject(request.projectSelector) : gitUrl ? await projectOfRepository(gitUrl, branch || null) : null;
    const refusal = await reasoningRequestRefusal(include_reasoning, (request as typeof request & { user: AuthUser }).user.role, its ?? null);
    if (refusal) return reply.status(403).send({ error: 'Forbidden', message: refusal, code: 'REASONING_OFF' });
    const asked = await projects.ask({
      ...(request.projectSelector ? { project: request.projectSelector } : {}),
      ...(gitUrl ? { gitUrl } : {}), ...(gitUrl && branch ? { branch } : {}), ...(path ? { path } : {}),
      ...(analyzers ? { analyzers } : {}), ...(include_reasoning !== undefined ? { includeReasoning: include_reasoning } : {}),
      trigger: 'manual',
    });
    const project = 'started' in asked ? asked.started.project : asked.waiting.project;
    const state = 'started' in asked ? asked.started.state : await projects.stateOf(project);
    return reply.status(202).send({
      message: 'started' in asked ? 'Analysis started' : `Analysis queued: ${placeInLine(asked.waiting.ahead)}.`,
      project: { id: project.id, name: project.name, slug: project.slug },
      status: statusOf(state, project),
      endpoints: {
        status: `/api/v1/analysis/status?project=${project.id}`,
        opportunities: `/api/v1/opportunities?project=${project.id}`,
      },
    });
  });

  /**
   * GET /api/v1/analysis/queue
   *
   * The workspace's analyses: the one running now (whichever project it is
   * for), how many wait, and the projects that wait, first in line first.
   * About no project in particular.
   */
  app.get('/api/v1/analysis/queue', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.send({ data: { running: projects.runningAnalysis(), queued: projects.queued(), waiting: await projects.waitingProjects() } });
  });

  /**
   * GET /api/v1/analysis/status
   *
   * A project's analysis status (phase, progress, error, and its place in
   * the line when an analysis of it waits), plus the analysis running on the
   * server now, whichever project it is for.
   */
  app.get('/api/v1/analysis/status', { preHandler: [authMiddleware] }, async (request, reply) => {
    const { record, state } = await projects.selected(request.projectSelector);
    return reply.send({
      data: statusOf(state, record),
    });
  });

  /**
   * GET /api/v1/analysis/history
   *
   * The selected project's analyses, newest first.
   */
  app.get('/api/v1/analysis/history', { preHandler: [authMiddleware] }, async (request, reply) => {
    const history = (await projectState(request)).getAnalysisHistory();
    return reply.send({ data: [...history].reverse(), total: history.length });
  });

  /**
   * GET /api/v1/analysis/brief
   *
   * The model's brief of the selected project's latest analysis (where to
   * start, likely noise, what drives the health index), or null when there is
   * none; each opportunity it names comes with its current title, rank and
   * status (a person may have decided it since).
   */
  app.get('/api/v1/analysis/brief', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    const brief = state.getAnalysisCache()?.brief;
    if (!brief) return reply.send({ data: null });
    const manager = state.getOpportunities();
    const ranking = rankingOf(manager.list());
    const named = (items: Array<{ opportunity_id: string; why: string }>): BriefedOpportunity[] => items.flatMap((i) => {
      const o = manager.get(i.opportunity_id);
      return o ? [{ ...i, title: o.title, status: o.status, rank: ranking.get(o.id)?.rank ?? null }] : [];
    });
    return reply.send({ data: { ...brief, start_with: named(brief.start_with), likely_noise: named(brief.likely_noise) } });
  });
}
