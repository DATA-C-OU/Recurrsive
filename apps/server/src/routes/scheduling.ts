/**
 * @module @recurrsive/server/routes/scheduling
 *
 * Scheduled reports: a cron expression (UTC) generates the latest analysis
 * as one or more report files, which are stored and downloadable, and
 * announced with the `report.generated` webhook event.
 *
 * - GET    /api/v1/schedules                         list
 * - POST   /api/v1/schedules                         create (cron validated)
 * - GET    /api/v1/schedules/:id                     read
 * - PUT    /api/v1/schedules/:id                     update
 * - DELETE /api/v1/schedules/:id                     delete
 * - POST   /api/v1/schedules/:id/run                 run now
 * - POST   /api/v1/schedules/:id/toggle              pause / resume
 * - GET    /api/v1/schedules/:id/runs                runs of one schedule
 * - GET    /api/v1/schedules/history                 all runs, newest first
 * - GET    /api/v1/schedules/runs/:runId/:format     download a generated file
 */

import type { FastifyInstance } from 'fastify';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';
import { generateId, nowISO, createLogger } from '@recurrsive/core';
import { generateReport } from '@recurrsive/presentation';
import { authMiddleware } from '../middleware/auth.js';
import { store } from '../store.js';
import { projects } from '../project-states.js';
import { findProject, isGitUrl } from '../project-records.js';
import { CronError, nextRun, parseCron } from '../cron.js';
import { dispatchWebhookEvent } from './webhooks.js';

const logger = createLogger({ context: { module: 'scheduling' } });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const REPORT_FORMATS = ['html', 'markdown', 'json', 'sarif'] as const;
type ReportFormat = (typeof REPORT_FORMATS)[number];

const CONTENT_TYPE: Record<ReportFormat, { type: string; ext: string }> = {
  html: { type: 'text/html; charset=utf-8', ext: 'html' },
  markdown: { type: 'text/markdown; charset=utf-8', ext: 'md' },
  json: { type: 'application/json; charset=utf-8', ext: 'json' },
  sarif: { type: 'application/sarif+json; charset=utf-8', ext: 'sarif' },
};

interface ScheduledReport {
  id: string;
  name: string;
  description: string;
  /** 5-field cron expression, evaluated in UTC. */
  schedule: string;
  timezone: 'UTC';
  formats: ReportFormat[];
  /** Analyzer IDs whose opportunities the report includes (empty = all). */
  analyzers: string[];
  includeExecutiveSummary: boolean;
  /** The project reported on; null = the project analysed most recently (schedules made before projects were chosen). */
  projectId: string | null;
  /** Re-analyse the project's repository before writing the report, so it reflects the code as it is now. */
  reanalyze: boolean;
  status: 'active' | 'paused' | 'error';
  lastRunAt: string | null;
  /** Null when the expression can never match again. */
  nextRunAt: string | null;
  totalRuns: number;
  createdAt: string;
  updatedAt: string;
}

interface ReportFile {
  format: ReportFormat;
  sizeBytes: number;
  downloadUrl: string;
}

interface ReportRun {
  id: string;
  scheduleId: string;
  /** The project reported on. */
  project?: { id: string | null; name: string };
  /** Whether this run re-analysed the project first. */
  reanalyzed?: boolean;
  status: 'generating' | 'completed' | 'failed';
  /** First requested format (kept for list views); every file is in `files`. */
  format: ReportFormat;
  files: ReportFile[];
  opportunityCount: number;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  sizeBytes: number;
  error: string | null;
}

/** Generated files kept (oldest are trimmed). */
const MAX_STORED_FILES = 500;
const MAX_RUNS = 2_000;
/** A schedule runs at most this often: each run may re-analyse a repository, which takes minutes. */
export const MIN_INTERVAL_MINUTES = 15;
/** Schedules on one server. */
export const MAX_SCHEDULES = 50;

const ANALYZER_IDS = ANALYZER_DEFINITIONS.map((a) => a.id);
const RULES_BY_ANALYZER = new Map(ANALYZER_DEFINITIONS.map((a) => [a.id, new Set(a.rules.map((r) => r.id))]));

function nextRunAt(expression: string, after = new Date()): string | null {
  return nextRun(expression, after)?.toISOString() ?? null;
}

/** Records written before the rewrite may carry fields that were never used; keep only the real ones. */
function normalize(s: ScheduledReport): ScheduledReport {
  const formats = (s.formats ?? []).filter((f): f is ReportFormat => (REPORT_FORMATS as readonly string[]).includes(f));
  return {
    id: s.id, name: s.name, description: s.description ?? '', schedule: s.schedule, timezone: 'UTC',
    formats: formats.length > 0 ? formats : ['html'], analyzers: s.analyzers ?? [],
    includeExecutiveSummary: s.includeExecutiveSummary ?? false, projectId: s.projectId ?? null, reanalyze: s.reanalyze ?? false, status: s.status, lastRunAt: s.lastRunAt ?? null,
    nextRunAt: s.nextRunAt ?? null, totalRuns: s.totalRuns ?? 0, createdAt: s.createdAt, updatedAt: s.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

/** Record a run as generating (before any slow work, so it can be shown at once). */
async function createRun(schedule: ScheduledReport): Promise<ReportRun> {
  const run: ReportRun = {
    id: generateId(), scheduleId: schedule.id, status: 'generating', format: schedule.formats[0]!, files: [],
    opportunityCount: 0, startedAt: nowISO(), completedAt: null, durationMs: 0, sizeBytes: 0, error: null,
  };
  await store.set('schedule_runs', run.id, run);
  return run;
}

/** Run a schedule now: re-analyse when it asks for it, then write every requested format. */
export async function executeScheduledRun(input: ScheduledReport): Promise<ReportRun> {
  const schedule = normalize(input);
  return completeRun(schedule, await createRun(schedule));
}

async function completeRun(schedule: ScheduledReport, run: ReportRun): Promise<ReportRun> {
  const runId = run.id;
  const startedAt = run.startedAt;
  try {
    const record = schedule.projectId ? await findProject(schedule.projectId) : null;
    if (schedule.projectId && !record) throw new Error('The project of this schedule no longer exists: choose another one.');
    let state = record ? await projects.stateOf(record) : projects.current();
    if (schedule.reanalyze) {
      const repository = record?.repository ?? (state.isInitialized() ? state.getRepository() : null);
      if (!repository) throw new Error('Nothing to re-analyse: no project has been analysed yet.');
      const started = await projects.start({ ...(isGitUrl(repository) ? { gitUrl: repository, branch: record?.branch ?? null } : { path: repository }), trigger: 'schedule' });
      await started.done;
      const status = started.state.getAnalysisStatus();
      if (status.phase === 'error') throw new Error(`Re-analysis failed: ${status.error ?? 'unknown error'}`);
      state = started.state;
      run.reanalyzed = true;
    }
    const cache = state.isInitialized() ? state.getAnalysisCache() : null;
    if (!cache) throw new Error('This project has not been analysed yet: run an analysis, or turn on re-analysis for this schedule.');
    run.project = { id: state.getProjectId(), name: state.getProjectInfo().name };

    const wanted = schedule.analyzers.length > 0
      ? new Set(schedule.analyzers.flatMap((a) => [...(RULES_BY_ANALYZER.get(a) ?? [])]))
      : null;
    const opportunities = cache.opportunities.filter((o) => !wanted || wanted.has(o.tags?.[0] ?? ''));
    const health = state.getHealthScore();

    for (const format of schedule.formats) {
      const content = generateReport(opportunities, format, {
        ...(health ? { healthScore: health.overall } : {}),
        title: schedule.name,
        includeActionItems: schedule.includeExecutiveSummary,
      });
      const sizeBytes = Buffer.byteLength(content, 'utf-8');
      await store.set('schedule_files', `${runId}:${format}`, { runId, format, content });
      run.files.push({ format, sizeBytes, downloadUrl: `/api/v1/schedules/runs/${runId}/${format}` });
      run.sizeBytes += sizeBytes;
    }
    await store.trim('schedule_files', MAX_STORED_FILES);

    run.status = 'completed';
    run.opportunityCount = opportunities.length;
    run.completedAt = nowISO();
    run.durationMs = Date.now() - Date.parse(startedAt);
    await store.set('schedule_runs', runId, run);
    await store.trim('schedule_runs', MAX_RUNS);

    const current = normalize((await store.get<ScheduledReport>('schedules', schedule.id)) ?? schedule);
    await store.set('schedules', schedule.id, {
      ...current, lastRunAt: run.completedAt, totalRuns: current.totalRuns + 1,
      status: current.status === 'error' ? 'active' : current.status, updatedAt: run.completedAt,
    });

    dispatchWebhookEvent('report.generated', {
      schedule: { id: schedule.id, name: schedule.name },
      run: { id: runId, opportunityCount: run.opportunityCount, files: run.files },
    }).catch((err: unknown) => logger.warn(`report.generated delivery failed: ${err instanceof Error ? err.message : String(err)}`));
    logger.info(`Schedule "${schedule.name}" run ${runId} produced ${run.files.length} file(s) in ${run.durationMs}ms`);
  } catch (err) {
    run.status = 'failed';
    run.completedAt = nowISO();
    run.durationMs = Date.now() - Date.parse(startedAt);
    run.error = err instanceof Error ? err.message : String(err);
    await store.set('schedule_runs', runId, run);
    logger.warn(`Schedule "${schedule.name}" run ${runId} failed: ${run.error}`);
  }
  return run;
}

let schedulerInterval: ReturnType<typeof setInterval> | null = null;

/** Run every active schedule whose time has come. Exported for tests. */
export async function runDueSchedules(now = new Date()): Promise<number> {
  let started = 0;
  for (const raw of await store.all<ScheduledReport>('schedules')) {
    const schedule = normalize(raw);
    if (schedule.status !== 'active' || !schedule.nextRunAt || Date.parse(schedule.nextRunAt) > now.getTime()) continue;
    // Advance first, so a slow run is never started twice by the next tick.
    await store.set('schedules', schedule.id, { ...schedule, nextRunAt: nextRunAt(schedule.schedule, now) });
    started++;
    await executeScheduledRun(schedule);
  }
  return started;
}

function startScheduler(): void {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    runDueSchedules().catch((err: unknown) => logger.error(`Scheduler error: ${err instanceof Error ? err.message : String(err)}`));
  }, 60_000);
  schedulerInterval.unref();
}

function stopScheduler(): void {
  if (schedulerInterval) clearInterval(schedulerInterval);
  schedulerInterval = null;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const scheduleFields = {
  name: { type: 'string', minLength: 1, maxLength: 200 },
  description: { type: 'string', maxLength: 2000 },
  schedule: { type: 'string', minLength: 9, maxLength: 120 },
  timezone: { type: 'string', enum: ['UTC'] },
  formats: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: [...REPORT_FORMATS] } },
  analyzers: { type: 'array', uniqueItems: true, items: { type: 'string', enum: ANALYZER_IDS } },
  includeExecutiveSummary: { type: 'boolean' },
  projectId: { type: ['string', 'null'], maxLength: 200 },
  reanalyze: { type: 'boolean' },
} as const;

type ScheduleBody = Partial<Pick<ScheduledReport, 'name' | 'description' | 'schedule' | 'formats' | 'analyzers' | 'includeExecutiveSummary' | 'projectId' | 'reanalyze' | 'status'>>;

function cronProblem(expression: string): string | null {
  try {
    const cron = parseCron(expression);
    let previous = nextRun(cron);
    if (!previous) return 'the expression never matches';
    // The closest two runs over the next ones decide (gaps can be uneven, as in "0,5 * * * *")
    for (let i = 0; i < 60; i++) {
      const next = nextRun(cron, previous);
      if (!next) break;
      if (next.getTime() - previous.getTime() < MIN_INTERVAL_MINUTES * 60_000) {
        return `it runs more often than every ${MIN_INTERVAL_MINUTES} minutes (each run may re-analyse the repository); for example "*/${MIN_INTERVAL_MINUTES} * * * *" or "0 * * * *"`;
      }
      previous = next;
    }
    return null;
  } catch (err) {
    return err instanceof CronError ? err.message : String(err);
  }
}

export async function registerSchedulingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/schedules', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const list = (await store.all<ScheduledReport>('schedules')).map(normalize).sort((a, b) => a.name.localeCompare(b.name));
    return reply.send({ data: list, total: list.length });
  });

  app.get('/api/v1/schedules/history', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const runs = (await store.all<ReportRun>('schedule_runs')).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return reply.send({ data: runs, total: runs.length });
  });

  app.get<{ Params: { runId: string; format: string } }>('/api/v1/schedules/runs/:runId/:format', { preHandler: [authMiddleware] }, async (request, reply) => {
    const { runId, format } = request.params;
    if (!(REPORT_FORMATS as readonly string[]).includes(format)) return reply.status(404).send({ error: 'Not Found', message: `Unknown format ${format}` });
    const file = await store.get<{ content: string }>('schedule_files', `${runId}:${format}`);
    if (!file) return reply.status(404).send({ error: 'Not Found', message: 'No such report file (it may have been trimmed)' });
    const { type, ext } = CONTENT_TYPE[format as ReportFormat];
    return reply
      .header('Content-Type', type)
      .header('Content-Disposition', `attachment; filename="recurrsive-report-${runId.slice(0, 8)}.${ext}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(file.content);
  });

  app.get<{ Params: { id: string } }>('/api/v1/schedules/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const schedule = await store.get<ScheduledReport>('schedules', request.params.id);
    if (!schedule) return reply.status(404).send({ error: 'Not Found', message: 'Schedule not found' });
    return reply.send({ data: normalize(schedule) });
  });

  app.post<{ Body: ScheduleBody }>('/api/v1/schedules', {
    preHandler: [authMiddleware],
    schema: { body: { type: 'object', required: ['name', 'schedule'], additionalProperties: false, properties: scheduleFields } },
  }, async (request, reply) => {
    const body = request.body;
    const problem = cronProblem(body.schedule!);
    if (problem) return reply.status(400).send({ error: 'Bad Request', message: `Invalid cron expression: ${problem}` });
    if ((await store.count('schedules')) >= MAX_SCHEDULES) {
      return reply.status(409).send({ error: 'Conflict', message: `This server has ${MAX_SCHEDULES} schedules, the most it keeps; delete one first.` });
    }
    if (body.projectId && !(await findProject(body.projectId))) return reply.status(400).send({ error: 'Bad Request', message: 'Unknown project.' });
    const now = nowISO();
    const schedule: ScheduledReport = {
      id: generateId(), name: body.name!, description: body.description ?? '', schedule: body.schedule!.trim(), timezone: 'UTC',
      formats: body.formats ?? ['html'], analyzers: body.analyzers ?? [], includeExecutiveSummary: body.includeExecutiveSummary ?? false,
      projectId: body.projectId ? (await findProject(body.projectId))!.id : null, reanalyze: body.reanalyze ?? true,
      status: 'active', lastRunAt: null, nextRunAt: nextRunAt(body.schedule!), totalRuns: 0, createdAt: now, updatedAt: now,
    };
    await store.set('schedules', schedule.id, schedule);
    return reply.status(201).send({ data: schedule });
  });

  app.put<{ Params: { id: string }; Body: ScheduleBody }>('/api/v1/schedules/:id', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: { ...scheduleFields, status: { type: 'string', enum: ['active', 'paused'] } },
      },
    },
  }, async (request, reply) => {
    const raw = await store.get<ScheduledReport>('schedules', request.params.id);
    if (!raw) return reply.status(404).send({ error: 'Not Found', message: 'Schedule not found' });
    const existing = normalize(raw);
    const body = request.body;
    if (body.schedule !== undefined) {
      const problem = cronProblem(body.schedule);
      if (problem) return reply.status(400).send({ error: 'Bad Request', message: `Invalid cron expression: ${problem}` });
    }
    if (body.projectId && !(await findProject(body.projectId))) return reply.status(400).send({ error: 'Bad Request', message: 'Unknown project.' });
    const expression = body.schedule?.trim() ?? existing.schedule;
    const updated: ScheduledReport = {
      ...existing,
      name: body.name ?? existing.name,
      description: body.description ?? existing.description,
      schedule: expression,
      formats: body.formats ?? existing.formats,
      analyzers: body.analyzers ?? existing.analyzers,
      includeExecutiveSummary: body.includeExecutiveSummary ?? existing.includeExecutiveSummary,
      projectId: body.projectId === undefined ? existing.projectId : body.projectId ? (await findProject(body.projectId))!.id : null,
      reanalyze: body.reanalyze ?? existing.reanalyze,
      status: body.status ?? existing.status,
      nextRunAt: body.schedule !== undefined ? nextRunAt(expression) : existing.nextRunAt,
      updatedAt: nowISO(),
    };
    await store.set('schedules', updated.id, updated);
    return reply.send({ data: updated });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/schedules/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    if (!(await store.delete('schedules', request.params.id))) {
      return reply.status(404).send({ error: 'Not Found', message: 'Schedule not found' });
    }
    // Its runs and generated files go with it
    for (const [id, run] of await store.entries<ReportRun>('schedule_runs')) {
      if (run.scheduleId !== request.params.id) continue;
      for (const file of run.files ?? []) await store.delete('schedule_files', `${run.id}:${file.format}`);
      await store.delete('schedule_runs', id);
    }
    return reply.status(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/v1/schedules/:id/run', { preHandler: [authMiddleware] }, async (request, reply) => {
    const schedule = await store.get<ScheduledReport>('schedules', request.params.id);
    if (!schedule) return reply.status(404).send({ error: 'Not Found', message: 'Schedule not found' });
    // A re-analysis can take minutes: answer with the run, which completes in the background
    const normalized = normalize(schedule);
    const run = await createRun(normalized);
    const answer = { ...run, files: [] }; // as recorded now; the run object changes as it completes
    completeRun(normalized, run).catch((err: unknown) => logger.error(`Schedule run ${run.id} could not be recorded: ${err instanceof Error ? err.message : String(err)}`));
    return reply.status(202).send({ data: answer });
  });

  app.get<{ Params: { id: string } }>('/api/v1/schedules/:id/runs', { preHandler: [authMiddleware] }, async (request, reply) => {
    const runs = (await store.all<ReportRun>('schedule_runs'))
      .filter((r) => r.scheduleId === request.params.id)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return reply.send({ data: runs, total: runs.length });
  });

  app.post<{ Params: { id: string } }>('/api/v1/schedules/:id/toggle', { preHandler: [authMiddleware] }, async (request, reply) => {
    const raw = await store.get<ScheduledReport>('schedules', request.params.id);
    if (!raw) return reply.status(404).send({ error: 'Not Found', message: 'Schedule not found' });
    const schedule = normalize(raw);
    const status = schedule.status === 'active' ? 'paused' : 'active';
    const updated = { ...schedule, status, nextRunAt: status === 'active' ? nextRunAt(schedule.schedule) : schedule.nextRunAt, updatedAt: nowISO() } as ScheduledReport;
    await store.set('schedules', updated.id, updated);
    return reply.send({ data: updated });
  });

  startScheduler();
  app.addHook('onClose', async () => {
    stopScheduler();
  });
}
