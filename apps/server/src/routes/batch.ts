/**
 * @module @recurrsive/server/routes/batch
 *
 * Batch analysis: several projects analyzed one after another in one run.
 * Each entry names a project here (its ID or slug), a git URL, or a
 * directory on the server; each is analyzed exactly as a single analysis
 * of it would be, and becomes or stays its own project.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { store } from '../store.js';
import { HttpError, projects } from '../project-states.js';
import { inBackground } from '../background.js';
import { INSTANCE } from '../instance.js';
import { findProject, isGitUrl } from '../project-records.js';
import { createLogger, generateId } from '@recurrsive/core';
import { authMiddleware } from '../middleware/auth.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Status of a single project within a batch. */
export type ProjectStatus = 'pending' | 'running' | 'completed' | 'failed';

/** Status of an entire batch run. */
export type BatchStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';

/** A single project entry within a batch. */
export interface BatchProject {
  /** What was asked for: a project's ID or slug, a git URL, or a directory on the server. */
  target: string;
  /** The project it is here, known once its analysis has started. */
  project?: { id: string; slug: string; name: string };
  /** Current analysis status. */
  status: ProjectStatus;
  /** ISO timestamp of when analysis started (null if pending). */
  started_at: string | null;
  /** ISO timestamp of when analysis completed (null if not done). */
  completed_at: string | null;
  /** Error message if analysis failed. */
  error?: string;
  /** What the completed analysis found. */
  findings_count?: number;
  opportunities_count?: number;
}

/** A batch analysis run. */
export interface BatchRun {
  /** Unique batch run ID. */
  batch_id: string;
  /** Overall batch status. */
  status: BatchStatus;
  /** Projects in the batch with individual status. */
  projects: BatchProject[];
  /** ISO timestamp of when the batch was submitted. */
  created_at: string;
  /** ISO timestamp of when the batch completed (null if still running). */
  completed_at: string | null;
  /** The server process that runs it (instance.ts): a restart closes it only once that process has stopped. */
  instance?: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_HISTORY = 50;

/** Projects one batch may hold. */
const MAX_PROJECTS = 10;

/** Unique for good: a count would hand out an ID again once old batches are trimmed. */
function generateBatchId(): string {
  return `batch_${generateId()}`;
}

const batchLogger = createLogger({ context: { component: 'server:routes:batch' } });


/** Change one entry of a stored batch, read fresh (the batch is written as its entries progress). False when the batch is gone. */
async function updateEntry(batchId: string, index: number, change: (entry: BatchProject) => void): Promise<boolean> {
  const batch = await store.get<BatchRun>('batches', batchId);
  if (!batch) return false;
  const entry = batch.projects[index];
  if (entry) {
    change(entry);
    await store.set<BatchRun>('batches', batchId, batch);
  }
  return true;
}

/**
 * Analyze one entry: a project's ID or slug is analyzed from its repository and branch; anything else is
 * a git URL or a server directory. Then the same path as every analysis: allowed roots checked, one
 * analysis at a time (it waits its turn). What it found, or it throws why it did not run or failed.
 */
async function analyzeEntry(batchId: string, index: number, target: string): Promise<Pick<BatchProject, 'findings_count' | 'opportunities_count'>> {
  const record = await findProject(target);
  const repository = record?.repository ?? target;
  const started = await projects.start({
    ...(isGitUrl(repository) ? { gitUrl: repository, branch: record?.branch ?? null } : { path: repository }),
    trigger: 'batch',
  });
  const { id, slug, name } = started.project;
  await updateEntry(batchId, index, (entry) => { entry.project = { id, slug, name }; });
  await started.done;
  const status = started.state.getAnalysisStatus();
  if (status.phase === 'error') throw new Error(status.error ?? 'Analysis failed');
  const cache = started.state.getAnalysisCache();
  return cache ? { findings_count: cache.findings.length, opportunities_count: cache.opportunities.length } : {};
}

/** Why an entry did not complete; a full queue's refusal is said as a refusal, never a silent drop. */
function failureOf(err: unknown): string {
  if (err instanceof HttpError && err.code === 'QUEUE_FULL') return `Refused: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Analyze each entry of a batch in turn, recording its status as it goes,
 * then set the batch's final status. An entry the analysis queue has no room
 * for is recorded as refused, with why. Exported for tests.
 */
export async function runBatchAnalysis(batchId: string): Promise<void> {
  const batch = await store.get<BatchRun>('batches', batchId);
  if (!batch) return;
  batch.status = 'running';
  await store.set<BatchRun>('batches', batchId, batch);

  for (const [index, { target }] of batch.projects.entries()) {
    const now = (): string => new Date().toISOString();
    if (!(await updateEntry(batchId, index, (entry) => { entry.status = 'running'; entry.started_at = now(); }))) return;
    let outcome: (entry: BatchProject) => void;
    try {
      const found = await analyzeEntry(batchId, index, target);
      outcome = (entry) => { Object.assign(entry, found, { status: 'completed', completed_at: now() }); };
      batchLogger.info(`Batch ${batchId}: "${target}" completed`);
    } catch (err) {
      const message = failureOf(err);
      outcome = (entry) => { Object.assign(entry, { status: 'failed', completed_at: now(), error: message }); };
      batchLogger.error(`Batch ${batchId}: "${target}" failed: ${message}`);
    }
    if (!(await updateEntry(batchId, index, outcome))) return;
  }

  const finalBatch = await store.get<BatchRun>('batches', batchId);
  if (!finalBatch) return;
  const statuses = finalBatch.projects.map((p) => p.status);
  finalBatch.status = statuses.every((s) => s === 'completed') ? 'completed' : statuses.every((s) => s === 'failed') ? 'failed' : 'partial';
  finalBatch.completed_at = new Date().toISOString();
  await store.set<BatchRun>('batches', batchId, finalBatch);
  batchLogger.info(`Batch ${batchId}: ${finalBatch.status} (${finalBatch.projects.length} projects)`);
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register batch analysis routes.
 *
 * @param app - Fastify instance.
 */
export async function registerBatchRoutes(app: FastifyInstance): Promise<void> {
  /**
   * POST /api/v1/batch/analyze
   *
   * Submit up to 10 projects for analysis one after another. Refused with
   * 429 while the analysis queue is full (RECURRSIVE_MAX_QUEUED_ANALYSES);
   * an entry whose turn comes while it is full is recorded as refused.
   *
   * Body:
   * - projects: string[] (each a project's ID or slug, a git URL, or a directory on the server)
   */
  app.post<{ Body: { projects: string[] } }>('/api/v1/batch/analyze', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object',
        required: ['projects'],
        additionalProperties: false,
        properties: {
          projects: {
            type: 'array',
            items: { type: 'string', minLength: 1, maxLength: 4096 },
            minItems: 1,
            maxItems: MAX_PROJECTS,
          },
        },
      },
    },
  }, async (request, reply) => {
    const targets = request.body.projects.map((t) => t.trim());
    const blank = targets.findIndex((t) => t === '');
    if (blank !== -1) {
      return reply.status(400).send({ error: 'Invalid request', message: `projects[${blank}] must be a non-empty string.` });
    }
    // The same project twice in one run would only analyze it twice
    const repeated = targets.find((t, i) => targets.indexOf(t) !== i);
    if (repeated) {
      return reply.status(400).send({ error: 'Invalid request', message: `"${repeated}" is listed more than once.` });
    }

    try {
      projects.assertCanQueue();
    } catch (err) {
      if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: 'Too Many Requests', message: err.message, code: err.code });
      throw err;
    }

    const batchId = generateBatchId();
    const batchRun: BatchRun = {
      batch_id: batchId,
      status: 'pending',
      projects: targets.map((target) => ({ target, status: 'pending' as ProjectStatus, started_at: null, completed_at: null })),
      instance: INSTANCE,
      created_at: new Date().toISOString(),
      completed_at: null,
    };

    await store.set<BatchRun>('batches', batchId, batchRun);
    await store.trim('batches', MAX_HISTORY);

    // Answer first; the analyses run in the background
    void inBackground(`Batch ${batchId}`, () => runBatchAnalysis(batchId));

    return reply.status(202).send({ data: batchRun });
  });

  /**
   * GET /api/v1/batch/status
   *
   * Return the current batch processing status — whether any batch is
   * actively running and a summary of recent/active jobs. The dashboard
   * polls this endpoint to display batch activity state.
   */
  app.get('/api/v1/batch/status', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const runs = await store.recent<BatchRun>('batches');
    const activeRuns = runs.filter((r) => r.status === 'pending' || r.status === 'running');
    const active = activeRuns.length > 0;

    const jobs = runs.slice(0, 10).map((r) => ({
      batch_id: r.batch_id,
      status: r.status,
      project_count: r.projects.length,
      completed: r.projects.filter((p) => p.status === 'completed').length,
      failed: r.projects.filter((p) => p.status === 'failed').length,
      created_at: r.created_at,
      completed_at: r.completed_at,
    }));

    return reply.status(200).send({
      data: {
        active,
        jobs,
      },
    });
  });

  /**
   * GET /api/v1/batch/status/:id
   *
   * Get the current status of a batch run by ID.
   */
  app.get<{
    Params: { id: string };
  }>('/api/v1/batch/status/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const { id } = request.params;
    const batch = await store.get<BatchRun>('batches', id);

    if (!batch) {
      return reply.status(404).send({
        error: 'Not found',
        message: `Batch run ${id} not found.`,
      });
    }

    return reply.status(200).send({
      data: batch,
    });
  });

  /**
   * GET /api/v1/batch/history
   *
   * Return past batch runs, ordered newest first.
   */
  app.get('/api/v1/batch/history', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const runs = await store.recent<BatchRun>('batches');

    return reply.status(200).send({
      data: runs,
      total: runs.length,
    });
  });
}
