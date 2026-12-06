/**
 * @module @recurrsive/server/project-states
 *
 * Every analysed project keeps its own state (results, decisions, history,
 * knowledge graph), and every surface reads the project it asks for:
 * `?project=<id or slug>` on any analysis-scoped route, or, without it, the
 * project analysed most recently.
 *
 * This module is also the one way an analysis starts (a person, a batch, a
 * schedule or a push): one analysis runs at a time, because each one uses a
 * full CPU core and memory proportional to the repository.
 */

import * as path from 'node:path';
import type { FastifyRequest } from 'fastify';
import { createLogger } from '@recurrsive/core';
import { store } from './store.js';
import { rm } from 'node:fs/promises';
import { adoptLegacyGraph, cloneRepository, projectGraphPath, removeClone, ServerState, type CurrentProject } from './state.js';
import { deleteProductionSource } from './production.js';
import { analysedPathOf, analysedPathOfProject, ensureProjectRecord, findProject, isValidBranch, type ProjectRecord } from './project-records.js';
import { checkLocalPath } from './security/paths.js';

const logger = createLogger({ context: { component: 'server:projects' } });

/** Project states kept open at once (each holds its results and an open SQLite graph). */
const MAX_OPEN = 8;

/** An error with the HTTP status the route should answer with. */
export class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly code?: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export type AnalysisTrigger = 'manual' | 'batch' | 'schedule' | 'push';

export interface AnalysisRequest {
  gitUrl?: string;
  /** For a git URL: the branch to analyse (default: the repository's default branch). */
  branch?: string | null;
  path?: string;
  analyzers?: string[];
  includeReasoning?: boolean;
  trigger: AnalysisTrigger;
}

export interface StartedAnalysis {
  project: ProjectRecord;
  state: ServerState;
  /** Settles when the analysis has finished (successfully or not); never rejects. */
  done: Promise<void>;
}

/** A readable project name from a git URL or a path: "https://github.com/org/app.git" → "app". */
export function projectNameOf(repository: string): string {
  const last = repository.replace(/\/+$/, '').replace(/\.git$/, '').split(/[/\\:]/).pop();
  return last && last.length > 0 ? last : 'project';
}

export class ProjectStates {
  /** Open states by analysed path, least recently used first. */
  private readonly open = new Map<string, ServerState>();
  private currentPath: string | null = null;
  /** What routes see before any analysis. */
  private readonly empty = new ServerState();
  private running: { projectId: string; name: string; trigger: AnalysisTrigger } | null = null;
  private waiting = 0;
  /** Analysed paths of the analyses waiting for their turn. */
  private readonly waitingPaths = new Set<string>();
  private tail: Promise<void> = Promise.resolve();

  /** The project analysed most recently (the default when a request names none). */
  current(): ServerState {
    return (this.currentPath && this.open.get(this.currentPath)) || this.empty;
  }

  /** The analysis running now, if any. */
  runningAnalysis(): { projectId: string; name: string; trigger: AnalysisTrigger } | null {
    return this.running ? { ...this.running } : null;
  }

  /** Whether an analysis of this repository is waiting for its turn (so a push need not queue another). */
  isWaiting(record: Pick<ProjectRecord, 'repository' | 'branch'>): boolean {
    return this.waitingPaths.has(analysedPathOfProject(record));
  }

  /** Analyses queued behind the running one. */
  queued(): number {
    return this.waiting;
  }

  /**
   * The state of the project a request names, or the current one.
   * @throws {HttpError} 404 UNKNOWN_PROJECT when no project has that id or slug.
   */
  async resolve(selector: string | undefined): Promise<ServerState> {
    if (!selector) {
      if (!this.currentPath) await this.adoptMostRecent();
      return this.current();
    }
    const record = await findProject(selector);
    if (!record) throw new HttpError(404, `No project with id or slug "${selector}".`, 'UNKNOWN_PROJECT');
    return this.stateOf(record);
  }

  /** The state of a project; an uninitialised one when it was never analysed. */
  async stateOf(record: ProjectRecord): Promise<ServerState> {
    const analysedPath = analysedPathOfProject(record);
    const open = this.touch(analysedPath);
    if (open) return open;
    if (!(await store.has('analysis_cache', analysedPath))) return new ServerState();
    return this.openState(analysedPath, record.name, record.repository);
  }

  /**
   * Start an analysis. A person's request is refused with 409 while another
   * runs; batches, schedules and pushes wait their turn.
   *
   * @throws {HttpError} 400 (no repository), 403 (path not allowed), 409 (busy), 422 (clone failed).
   */
  async start(request: AnalysisRequest): Promise<StartedAnalysis> {
    if (!request.gitUrl && !request.path) throw new HttpError(400, 'Give either "gitUrl" (a git repository URL) or "path" (an allowed local directory).');
    const branch = request.gitUrl && request.branch ? request.branch : null;
    if (branch && !isValidBranch(branch)) throw new HttpError(400, `"${branch}" is not a branch name.`);
    if (request.trigger === 'manual' && (this.running || this.waiting > 0)) {
      const r = this.running;
      throw new HttpError(409, r ? `An analysis of ${r.name} is running; try again when it finishes.` : 'Analyses are queued; try again shortly.', 'ANALYSIS_RUNNING');
    }

    // Local paths must be under an allowed root; git URLs are cloned when their turn comes.
    let localPath: string | null = null;
    if (!request.gitUrl) {
      const check = await checkLocalPath(request.path!);
      if (!check.ok) throw new HttpError(403, check.reason);
      localPath = check.path;
    }
    const analysedPath = localPath ?? analysedPathOf(request.gitUrl!, branch);
    const name = projectNameOf(request.gitUrl ?? localPath!);

    this.waiting++;
    this.waitingPaths.add(analysedPath);
    let release!: () => void;
    const turn = this.tail;
    this.tail = new Promise<void>((r) => { release = r; });
    await turn;
    this.waiting--;
    this.waitingPaths.delete(analysedPath);

    let cloned: string | null = null;
    try {
      if (request.gitUrl) {
        this.running = { projectId: '', name, trigger: request.trigger };
        try {
          cloned = await cloneRepository(request.gitUrl, branch);
        } catch (err) {
          throw new HttpError(422, err instanceof Error ? err.message : String(err), 'CLONE_FAILED');
        }
      }
      const project = await ensureProjectRecord({ repository: request.gitUrl ?? analysedPath, branch, analysedPath, name: branch ? `${name} (${branch})` : name });
      this.running = { projectId: project.id, name: project.name, trigger: request.trigger };
      const state = this.touch(analysedPath) ?? (await this.openState(analysedPath, project.name, project.repository));
      state.markAnalysisStarting();
      this.currentPath = analysedPath;
      logger.info(`Analysis of ${project.name} started (${request.trigger})`);

      const done = state.runAnalysis(request.analyzers, request.includeReasoning)
        .then(() => undefined, (err: unknown) => logger.error(`Analysis of ${project.name} failed: ${err instanceof Error ? err.message : String(err)}`))
        .finally(async () => {
          if (cloned) await removeClone(cloned);
          this.running = null;
          release();
        });
      return { project, state, done };
    } catch (err) {
      if (cloned) await removeClone(cloned);
      this.running = null;
      release();
      throw err;
    }
  }

  /**
   * Delete a project and everything recorded about it: results, history,
   * outcomes, knowledge graph, exports and scheduled reports of it (its
   * schedules are paused). Refused while it is being analysed.
   */
  async forget(record: ProjectRecord): Promise<void> {
    if (this.running?.projectId === record.id) {
      throw new HttpError(409, `${record.name} is being analysed; delete it when the analysis finishes.`, 'ANALYSIS_RUNNING');
    }
    const analysedPath = analysedPathOfProject(record);
    const open = this.open.get(analysedPath);
    if (open) {
      this.open.delete(analysedPath);
      await open.dispose();
    }
    if (this.currentPath === analysedPath) this.currentPath = null;
    for (const key of [analysedPath, record.id]) {
      await store.delete('analysis_cache', key);
      await store.delete('analysis_history', key);
    }
    for (const [id, outcome] of await store.entries<{ project?: string }>('outcomes')) {
      if (outcome.project === analysedPath) await store.delete('outcomes', id);
    }
    const last = await store.get<CurrentProject>('server_state', 'current');
    if (last?.projectPath === analysedPath) await store.delete('server_state', 'current');
    const graph = projectGraphPath(analysedPath);
    if (graph !== ':memory:') for (const suffix of ['', '-wal', '-shm']) await rm(graph + suffix, { force: true });
    await deleteProductionSource(record.id);
    // Exports and scheduled reports of it hold its findings: they go with it
    for (const [id, exported] of await store.entries<{ project?: { id: string | null } }>('exports')) {
      if (exported.project?.id !== record.id) continue;
      await store.delete('export_files', id);
      await store.delete('exports', id);
    }
    for (const [id, run] of await store.entries<{ project?: { id: string | null }; files?: Array<{ format: string }> }>('schedule_runs')) {
      if (run.project?.id !== record.id) continue;
      for (const file of run.files ?? []) await store.delete('schedule_files', `${id}:${file.format}`);
      await store.delete('schedule_runs', id);
    }
    // A schedule of it would fail every time: paused, kept for its owner to point elsewhere or delete
    for (const [id, schedule] of await store.entries<{ projectId?: string | null; status: string }>('schedules')) {
      if (schedule.projectId === record.id && schedule.status === 'active') await store.set('schedules', id, { ...schedule, status: 'paused', updatedAt: new Date().toISOString() });
    }
    await store.delete('projects', record.id);
    logger.info(`Deleted project ${record.name} and its recorded data`);
  }

  /** With no current project (none restored, or it was deleted): the one analysed most recently, if any. */
  private async adoptMostRecent(): Promise<void> {
    const analysed = (await store.all<ProjectRecord>('projects'))
      .filter((p) => p.lastAnalysis)
      .sort((a, b) => (b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? ''));
    for (const record of analysed) {
      const analysedPath = analysedPathOfProject(record);
      if (!(await store.has('analysis_cache', analysedPath))) continue;
      this.touch(analysedPath) ?? (await this.openState(analysedPath, record.name, record.repository));
      this.currentPath = analysedPath;
      return;
    }
  }

  /** After a restart: reopen the project analysed last. */
  async restoreLast(): Promise<boolean> {
    const last = await store.get<CurrentProject>('server_state', 'current');
    if (!last || !(await store.has('analysis_cache', last.projectPath))) return false;
    await adoptLegacyGraph(last.projectPath);
    const state = await this.openState(last.projectPath, last.projectName, last.repository);
    this.currentPath = last.projectPath;
    logger.info(`Restored the last analysed project: ${last.projectName} (${last.analyzedAt})`);
    return state.getAnalysisCache() !== null;
  }

  /** Close every open state (shutdown, tests). Stored results are kept. */
  async closeAll(): Promise<void> {
    for (const state of this.open.values()) await state.dispose();
    this.open.clear();
    this.currentPath = null;
  }

  private touch(analysedPath: string): ServerState | undefined {
    const state = this.open.get(analysedPath);
    if (state) {
      this.open.delete(analysedPath);
      this.open.set(analysedPath, state);
    }
    return state;
  }

  private async openState(analysedPath: string, name: string, repository: string): Promise<ServerState> {
    const state = new ServerState();
    await state.initialize(analysedPath, name || path.basename(analysedPath), repository);
    this.open.set(analysedPath, state);
    for (const [key, candidate] of this.open) {
      if (this.open.size <= MAX_OPEN) break;
      if (key === this.currentPath || key === analysedPath || candidate.getAnalysisStatus().phase === 'collecting' || candidate.getAnalysisStatus().phase === 'analyzing') continue;
      this.open.delete(key);
      await candidate.dispose();
    }
    return state;
  }
}

/** The server's projects. */
export const projects = new ProjectStates();

declare module 'fastify' {
  interface FastifyRequest {
    /** `?project=` of the request (taken out of the query before validation). */
    projectSelector?: string;
  }
}

/**
 * The project state a request reads: the one named by `?project=`, or the
 * project analysed most recently.
 */
export function projectState(request: FastifyRequest): Promise<ServerState> {
  return projects.resolve(request.projectSelector);
}
