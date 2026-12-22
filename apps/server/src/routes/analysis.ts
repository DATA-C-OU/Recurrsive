/**
 * @module @recurrsive/server/routes/analysis
 *
 * Analysis trigger, status, and history routes.
 *
 * @packageDocumentation
 */

import { STATUS_CODES } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { rankingOf } from '@recurrsive/opportunities';
import { projects, projectState, HttpError } from '../project-states.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { reasoningRequestRefusal } from '../analysis-settings.js';
import type { ServerState } from '../state.js';

interface AnalyzeBody {
  path?: string;
  gitUrl?: string;
  branch?: string;
  analyzers?: string[];
  include_reasoning?: boolean;
}

/**
 * Register analysis management routes.
 *
 * @param app - Fastify instance.
 */
/**
 * A project's analysis status as every route gives it: its own phase,
 * progress and error, the project, and what the server is running and has
 * queued now, whichever project that is for.
 */
function statusOf(state: ServerState) {
  return { ...state.getAnalysisStatus(), project_id: state.getProjectId(), running: projects.runningAnalysis(), queued: projects.queued() };
}

export async function registerAnalysisRoutes(app: FastifyInstance): Promise<void> {
  /**
   * POST /api/v1/analyze
   *
   * Analyze a git URL (cloned with the host's stored token when it has one)
   * or an allowed local path. Answers 202 once the analysis has started, with
   * the project it belongs to; progress comes over WebSocket and
   * GET /api/v1/analysis/status?project=<id>. One analysis runs at a time: a
   * second request gets 409. `include_reasoning: true` spends on the model:
   * it is refused (403) while the analysis setting `enable_reasoning` is off,
   * unless an admin asks; `false` is always accepted.
   */
  app.post<{ Body: AnalyzeBody }>('/api/v1/analyze', {
    preHandler: [authMiddleware],
    schema: {
      // Unknown fields are refused, not ignored: a misspelled option (includeReasoning) must not silently do nothing
      body: {
        type: 'object', additionalProperties: false,
        properties: {
          path: { type: 'string', minLength: 1, maxLength: 4096 },
          gitUrl: { type: 'string', minLength: 1, maxLength: 2048 },
          branch: { type: 'string', minLength: 1, maxLength: 255 },
          analyzers: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, maxItems: 50 },
          include_reasoning: { type: 'boolean', description: 'Explain every open opportunity with the configured model, reusing explanations whose input is unchanged (default: the analysis setting enable_reasoning). true is refused (403) while that setting is off, unless an admin asks' },
        },
      },
    },
  }, async (request, reply) => {
    const { path, gitUrl, branch, analyzers, include_reasoning } = request.body;
    const refusal = await reasoningRequestRefusal(include_reasoning, (request as typeof request & { user: AuthUser }).user.role);
    if (refusal) return reply.status(403).send({ error: 'Forbidden', message: refusal, code: 'REASONING_OFF' });
    try {
      const started = await projects.start({
        ...(gitUrl ? { gitUrl } : {}), ...(gitUrl && branch ? { branch } : {}), ...(path ? { path } : {}),
        ...(analyzers ? { analyzers } : {}), ...(include_reasoning !== undefined ? { includeReasoning: include_reasoning } : {}),
        trigger: 'manual',
      });
      return reply.status(202).send({
        message: 'Analysis started',
        project: { id: started.project.id, name: started.project.name, slug: started.project.slug },
        status: statusOf(started.state),
        endpoints: {
          status: `/api/v1/analysis/status?project=${started.project.id}`,
          opportunities: `/api/v1/opportunities?project=${started.project.id}`,
        },
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return reply.status(err.statusCode).send({
          // HTTP's name for the status (a server stopping: Service Unavailable), a clone that failed said as such
          error: err.statusCode === 422 ? 'Clone failed' : (STATUS_CODES[err.statusCode] ?? 'Error'),
          message: err.message,
          ...(err.code ? { code: err.code } : {}),
        });
      }
      throw err;
    }
  });

  /**
   * GET /api/v1/analysis/queue
   *
   * The workspace's analyses: the one running now (whichever project it is
   * for) and how many wait. About no project in particular.
   */
  app.get('/api/v1/analysis/queue', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.send({ data: { running: projects.runningAnalysis(), queued: projects.queued() } });
  });

  /**
   * GET /api/v1/analysis/status
   *
   * A project's analysis status (phase, progress, error), plus the analysis
   * running on the server now, whichever project it is for.
   */
  app.get('/api/v1/analysis/status', { preHandler: [authMiddleware] }, async (request, reply) => {
    const state = await projectState(request);
    return reply.send({
      data: statusOf(state),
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
    const named = (items: Array<{ opportunity_id: string; why: string }>) => items.flatMap((i) => {
      const o = manager.get(i.opportunity_id);
      return o ? [{ ...i, title: o.title, status: o.status, rank: ranking.get(o.id)?.rank ?? null }] : [];
    });
    return reply.send({ data: { ...brief, start_with: named(brief.start_with), likely_noise: named(brief.likely_noise) } });
  });
}
