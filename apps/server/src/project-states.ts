/**
 * @module server/project-states
 *
 * Every analyzed project keeps its own state (results, decisions, history,
 * knowledge graph), and every surface reads the project it names:
 * `?project=<id or slug>` on any analysis-scoped route. Without it, a server
 * with one project reads that one; with several, the request is refused
 * (400 PROJECT_REQUIRED, naming them): which project a person or an agent is
 * reading never changes behind their back (a push or a schedule analyzing
 * another project does not move it).
 *
 * This module is also the one way an analysis starts (a person, a
 * schedule, a push, or the server keeping a project current): one analysis runs at a time, because each one uses a
 * full CPU core and memory proportional to the repository. The others wait
 * in one line, in the order they were asked for, and each can say how many
 * run before it.
 */

import * as path from 'node:path';
import type { FastifyRequest } from 'fastify';
import { cloneAddress, PRODUCT, createLogger, generateId, nowISO, plural } from '#core';
import { forgetConversationsAbout } from './ask/conversations.js';
import { store } from './store.js';
import { rename, rm } from 'node:fs/promises';
import { assertFetchable, cloneRepository, removeClone, repositoryHeads, RepositoryTooLargeError } from './checkout.js';
import { projectFactCachePath, projectGraphPath, ServerState, type AnalysisCache } from './state.js';
import { deleteProductionSource } from './production.js';
import { isPersonal } from './config/personal.js';
import { changedSince, folderOf, letGo, settleFolder } from './personal.js';
import { LOOKS } from './project-looks.js';
import { analysedPathOf, analysedPathOfProject, ensureProjectRecord, findProject, gitUrlProblem, isGitUrl, isValidBranch, projectOfRepository, type ProjectRecord } from './project-records.js';
import { checkLocalPath } from './security/paths.js';
import { limit } from './config/limits.js';
import { getAnalysisSettings, isExplained } from './analysis-settings.js';
import { forgetIssuesOf } from './connections/issues.js';
import { stopPullRequests } from './connections/pull-requests.js';
import { inBackground } from './background.js';
import { forgetFixesOf } from './fixes.js';
import { STANDINGS } from './standings.js';
import { INSTANCE } from './instance.js';
import { HttpError } from './http-error.js';
import { turnInLine, turnIsTaken } from './turns.js';

const logger = createLogger({ context: { component: 'server:projects' } });

/** Project states kept open at once (each holds its results and an open SQLite graph). */
const MAX_OPEN = 8;

/** What the store keeps of a project's analyses, each under the path it is analyzed at: what goes when it is deleted, and follows it when it moves. */
const KEPT_BY_PATH = ['analysis_cache', 'analysis_code', 'analysis_history', 'outcomes', STANDINGS] as const;

/** Who asked: a person, a schedule, a push GitHub announced, or the server itself, to keep a project current. */
export type AnalysisTrigger = 'manual' | 'schedule' | 'push' | 'current';

export interface AnalysisRequest {
  /** The project to analyze again, by id or slug, at the address and branch it has: what a request says when it gives no address. */
  project?: string;
  gitUrl?: string;
  /** For a git URL: the branch to analyze (default: the repository's default branch). */
  branch?: string | null;
  path?: string;
  analyzers?: string[];
  includeReasoning?: boolean;
  trigger: AnalysisTrigger;
}

/** Where the analysis running now is recorded, by analyzed path, until it ends. */
export const RUNNING_ANALYSES = 'running_analyses';

/** What is recorded of a running analysis: enough to close it in its project's history after a restart. */
export interface RunningAnalysis {
  analysedPath: string;
  name: string;
  trigger: AnalysisTrigger;
  startedAt: string;
  includeReasoning: boolean;
  /** The server process that runs it (instance.ts): a restart closes it only once that process has stopped. */
  instance?: string;
}

/** Where the analyses that wait for their turn are recorded, until each has it. */
export const WAITING_ANALYSES = 'waiting_analyses';

/** What is recorded of a waiting analysis: enough to ask for it again when the server that had it stopped. */
interface WaitingAnalysis {
  request: AnalysisRequest;
  analysedPath: string;
  name: string;
  /** Its place in the line, in the order they were asked for. */
  at: number;
  /** The server process it waits in (instance.ts): asked for again only once that process has stopped. */
  instance: string;
}

export interface StartedAnalysis {
  project: ProjectRecord;
  state: ServerState;
  /** Settles when the analysis has finished (successfully or not); never rejects. */
  done: Promise<void>;
}

/** What a person's request to analyze was answered with: it started, or it waits its turn behind `ahead` others. */
export type AskedAnalysis =
  | { started: StartedAnalysis }
  | { waiting: { project: ProjectRecord; ahead: number } };

/** An analysis's turn: what gives the next one its own, and the record of its wait, when it waited. */
interface Turn {
  release: () => void;
  waited: string | null;
}

/** Where an analysis runs and what it is called. */
interface AnalysisTarget {
  gitUrl: string | null;
  branch: string | null;
  analysedPath: string;
  name: string;
}

/** A readable project name from a git URL or a path: "https://github.com/org/app.git" → "app". */
export function projectNameOf(repository: string): string {
  const last = repository.replace(/\/+$/, '').replace(/\.git$/, '').split(/[/\\:]/).pop();
  return last && last.length > 0 ? last : 'project';
}

/** What a request asks to analyze, as given: a git URL (and branch), or a local path. */
type RequestedRepository = { gitUrl: string; branch: string | null } | { path: string };

/** The repository a request names, checked as written: 400 when it names none, a malformed URL or a malformed branch. */
function checkedRepository(request: AnalysisRequest): RequestedRepository {
  if (request.gitUrl) {
    const gitUrl = cloneAddress(request.gitUrl);
    const urlProblem = gitUrlProblem(gitUrl);
    if (urlProblem) throw new HttpError(400, `"gitUrl" ${urlProblem}.`);
    const branch = request.branch || null;
    if (branch && !isValidBranch(branch)) throw new HttpError(400, `"${branch}" is not a branch name.`);
    return { gitUrl, branch };
  }
  if (!request.path) throw new HttpError(400, 'Say what to analyze: "gitUrl" (a git repository URL), "path" (an allowed local directory), or ?project=<id or slug> for a project this server has.');
  return { path: request.path };
}

/** A project's repository as a request would give it: its address and branch, or where it is on this server. */
function addressOf(project: Pick<ProjectRecord, 'repository' | 'branch'>): RequestedRepository {
  return isGitUrl(project.repository) ? { gitUrl: project.repository, branch: project.branch ?? null } : { path: project.repository };
}

/** The project whose repository and branch these are, when there is one. */
async function recordAt(analysedPath: string): Promise<ProjectRecord | undefined> {
  return (await store.all<ProjectRecord>('projects')).find((p) => analysedPathOfProject(p) === analysedPath);
}

/** Where an analysis runs and what it is called. A local path must be under an allowed root (403); a git URL is cloned when its turn comes. */
async function targetOf(repository: RequestedRepository): Promise<AnalysisTarget> {
  if ('gitUrl' in repository) {
    const { branch } = repository;
    // The same repository is the same project however its address is written: it is analyzed under the address the project has
    const gitUrl = (await projectOfRepository(repository.gitUrl, branch))?.repository ?? repository.gitUrl;
    return { gitUrl, branch, analysedPath: analysedPathOf(gitUrl, branch), name: projectNameOf(gitUrl) };
  }
  const check = await checkLocalPath(repository.path);
  if (!check.ok) throw new HttpError(403, check.reason);
  return { gitUrl: null, branch: null, analysedPath: check.path, name: projectNameOf(check.path) };
}

/** A clone of the repository at the branch; 422 when it cannot be cloned (too large, unreachable, refused). */
async function cloneFor(gitUrl: string, branch: string | null): Promise<string> {
  try {
    return await cloneRepository(gitUrl, branch);
  } catch (err) {
    throw new HttpError(422, err instanceof Error ? err.message : String(err), err instanceof RepositoryTooLargeError ? 'REPOSITORY_TOO_LARGE' : 'CLONE_FAILED');
  }
}

export class ProjectStates {
  /** Open states by analyzed path, least recently used first. */
  private readonly open = new Map<string, ServerState>();
  /** What routes see while the server has no project. */
  private readonly empty = new ServerState();
  private running: { projectId: string; name: string; trigger: AnalysisTrigger } | null = null;
  /** Set once the server is closing: no analysis starts after it. */
  private stopping = false;
  /** What was asked for by the analysis that has the turn. */
  private asked: { request: AnalysisRequest; target: AnalysisTarget } | null = null;
  /** The record by which the analysis a closing server stops is asked for again. */
  private askAfterStop: string | null = null;
  /** The place last given in the line, as it is recorded. */
  private lastPlace = 0;
  /** The analyzed paths of what waits for its turn, first in line first. */
  private readonly line: string[] = [];
  /** The analyzed path of the analysis that has the turn; null when none has, or work between two of them. */
  private turnOf: string | null = null;
  /** Whether the analysis that has the turn says so in its project's status yet: until it does, the project still waits. */
  private begun = false;

  /** The analysis running now, if any. */
  runningAnalysis(): { projectId: string; name: string; trigger: AnalysisTrigger } | null {
    return this.running ? { ...this.running } : null;
  }

  /** Whether an analysis of this repository is waiting for its turn (so a push need not queue another). */
  isWaiting(record: Pick<ProjectRecord, 'repository' | 'branch'>): boolean {
    return this.line.includes(analysedPathOfProject(record));
  }

  /** Analyses queued behind the running one. */
  queued(): number {
    return this.line.length;
  }

  /** The projects whose analyses wait, first in line first (an analysis of a repository with no project yet is counted by `queued` alone). */
  async waitingProjects(): Promise<Array<{ projectId: string; name: string }>> {
    if (this.line.length === 0) return [];
    const byPath = new Map((await store.all<ProjectRecord>('projects')).map((p) => [analysedPathOfProject(p), p]));
    return this.line.flatMap((analysedPath) => {
      const project = byPath.get(analysedPath);
      return project ? [{ projectId: project.id, name: project.name }] : [];
    });
  }

  /**
   * How many analyses run before this project's, when one of it waits for its turn; null when none does.
   * One whose turn has come and whose status does not say so yet is next (0): from the request to the end,
   * a project's status never reads as the analysis before this one.
   */
  aheadOf(record: Pick<ProjectRecord, 'repository' | 'branch'>): number | null {
    const analysedPath = analysedPathOfProject(record);
    return this.placeOf(analysedPath) ?? (this.turnOf === analysedPath && !this.begun ? 0 : null);
  }

  /** How many analyses have the turn: one, or none while it is free or something runs between two of them. */
  private analysesRunning(): 0 | 1 {
    return this.turnOf === null ? 0 : 1;
  }

  private placeOf(analysedPath: string): number | null {
    const at = this.line.indexOf(analysedPath);
    return at < 0 ? null : at + this.analysesRunning();
  }

  /** The project a request names and its state; without a name, the server's only project (none while it has none). */
  async selected(selector: string | undefined, to: 'read' | 'analyze' = 'read'): Promise<{ record: ProjectRecord | null; state: ServerState }> {
    if (selector) {
      const record = await findProject(selector);
      if (!record) throw new HttpError(404, `No project with id or slug "${selector}".`, 'UNKNOWN_PROJECT');
      return { record, state: await this.stateOf(record) };
    }
    const all = await store.all<ProjectRecord>('projects');
    if (all.length === 0) return { record: null, state: this.empty };
    if (all.length === 1) return { record: all[0]!, state: await this.stateOf(all[0]!) };
    const slugs = all.map((p) => p.slug).sort();
    const named = `${slugs.slice(0, 10).join(', ')}${slugs.length > 10 ? ', …' : ''}`;
    throw new HttpError(
      400,
      `This server has ${all.length} projects (${named}): name the one to ${to} with ?project=<slug>.`,
      'PROJECT_REQUIRED',
    );
  }

  /**
   * The state of the project a request names; without a name, the server's
   * only project (or an empty state while it has none).
   * @throws {HttpError} 404 UNKNOWN_PROJECT when no project has that id or slug.
   * @throws {HttpError} 400 PROJECT_REQUIRED when none is named and the server has several.
   */
  async resolve(selector: string | undefined): Promise<ServerState> {
    return (await this.selected(selector)).state;
  }

  /**
   * The state of a project; an uninitialised one when nothing was ever
   * recorded of its analyses. A project whose analyses all failed has them in
   * its history, and opens with it: the failures are what there is to show.
   */
  async stateOf(record: ProjectRecord): Promise<ServerState> {
    const analysedPath = analysedPathOfProject(record);
    const open = this.touch(analysedPath);
    if (open) {
      await open.takeIn();
      return open;
    }
    await settleFolder(analysedPath, record.repository);
    const recorded = (await store.has('analysis_cache', analysedPath)) || (await store.has('analysis_history', analysedPath)) || (await changedSince(analysedPath)) !== null;
    if (!recorded) return new ServerState();
    return this.openState(analysedPath, record.name, record.repository);
  }

  /** On a person's own computer: what was done in a terminal since is read, of every project in a folder, before they are listed. */
  async lookInFolders(): Promise<void> {
    if (!isPersonal()) return;
    await Promise.all((await store.all<ProjectRecord>('projects')).map(async (record) => {
      const analysedPath = analysedPathOfProject(record);
      await settleFolder(analysedPath, record.repository);
      if (await changedSince(analysedPath)) await this.stateOf(record);
    }));
  }

  /**
   * Refuse to queue another analysis when as many wait as the server queues
   * (MAX_QUEUED_ANALYSES, default 20): each waiting analysis is
   * held in memory until its turn, and a full queue would take hours to
   * drain. Checked by every way an analysis is queued, before it is.
   *
   * @throws {HttpError} 429 QUEUE_FULL.
   */
  assertCanQueue(): void {
    const max = limit('maxQueuedAnalyses');
    if (this.line.length >= max) {
      throw new HttpError(
        429,
        `The analysis queue is full: ${plural(this.line.length, 'analysis waits', 'analyses wait')} for a turn, the most this server queues (${PRODUCT.setting('MAX_QUEUED_ANALYSES')}=${max}). Try again when some have run.`,
        'QUEUE_FULL',
      );
    }
  }

  /**
   * A person's request to analyze. With nothing running or waiting it starts,
   * and the answer is the analysis under way. Otherwise it takes its place in
   * the line and is answered at once with how many analyses run before it:
   * a team with several repositories is not told to try again. Asked again
   * for a repository that already waits, it is given that place, not a
   * second one; for the one being analyzed now, it is refused (409).
   *
   * What waits is checked when it is asked for, not when its turn comes: a
   * mistyped address is said to the person who typed it, and the project is
   * recorded, so that its page says it waits.
   *
   * @throws {HttpError} 400, 403, 422 as `start`; 409 ANALYSIS_RUNNING for the repository being analyzed; 429 when the line is full.
   */
  async ask(request: AnalysisRequest): Promise<AskedAnalysis> {
    this.assertTaking();
    const target = await this.requested(request);
    if (!turnIsTaken() && this.line.length === 0) return { started: await this.run(request, target, this.turnFor(request, target)) };
    if (this.turnOf === target.analysedPath && this.running) {
      throw new HttpError(409, `${this.running.name} is being analyzed now; its results follow when it finishes.`, 'ANALYSIS_RUNNING');
    }
    this.assertCanQueue();
    if (target.gitUrl && this.placeOf(target.analysedPath) === null) {
      try {
        await assertFetchable(target.gitUrl, target.branch);
      } catch (err) {
        throw new HttpError(422, err instanceof Error ? err.message : String(err), 'CLONE_FAILED');
      }
    }
    const project = await ensureProjectRecord({ repository: target.gitUrl ?? target.analysedPath, branch: target.branch, analysedPath: target.analysedPath, name: target.branch ? `${target.name} (${target.branch})` : target.name });
    // Counted and taken with nothing awaited between: two requests cannot be given one place
    const waits = this.placeOf(target.analysedPath);
    if (waits !== null) return { waiting: { project, ahead: waits } };
    const ahead = this.line.length + this.analysesRunning();
    this.inLine(request, target, project.name);
    return { waiting: { project, ahead } };
  }

  /** Take a place in the line now, and run when its turn comes, with nobody left waiting on it: that it did not start is logged. */
  private inLine(request: AnalysisRequest, target: AnalysisTarget, name: string): void {
    const turn = this.turnFor(request, target);
    void inBackground(`Analysis of ${name}, waiting its turn`, () => this.run(request, target, turn).then(
      (started) => started.done,
      (err: unknown) => { logger.warn(`The analysis of ${name} that waited its turn did not start: ${err instanceof Error ? err.message : String(err)}`); },
    ));
  }

  /**
   * What a request asks to analyze. The address it gives; or the project it names, at the address and branch
   * that project has; or, with neither, the server's only project, as every route reads it. A project named
   * beside an address that is not its own is refused: one of the two was not meant.
   *
   * @throws {HttpError} 400 (nothing to analyze, PROJECT_REQUIRED, PROJECT_MISMATCH), 403 (path not allowed), 404 UNKNOWN_PROJECT.
   */
  private async requested(request: AnalysisRequest): Promise<AnalysisTarget> {
    const addressed = Boolean(request.gitUrl || request.path);
    const named = request.project !== undefined || !addressed ? (await this.selected(request.project, 'analyze')).record : null;
    const target = await targetOf(named && !addressed ? addressOf(named) : checkedRepository(request));
    const its = named ?? (await recordAt(target.analysedPath));
    if (request.includeReasoning === true && its?.modelReads === false) {
      throw new HttpError(409, `No model may read ${its.name}: its settings say so. Ask for the analysis without its explanations.`, 'NOT_FOR_MODELS');
    }
    if (named && analysedPathOfProject(named) !== target.analysedPath) {
      throw new HttpError(400, `?project=${request.project} is the project "${named.name}", and the address given is not its repository: say what to analyze one way.`, 'PROJECT_MISMATCH');
    }
    return target;
  }

  /**
   * Start an analysis and wait for its turn: what a schedule and a
   * push do, up to MAX_QUEUED_ANALYSES waiting (429 beyond). A
   * person's request goes through `ask`, which answers before the turn.
   *
   * @throws {HttpError} 400 (no repository), 403 (path not allowed), 422 (clone failed), 429 (queue full), 503 (the server is stopping).
   */
  async start(request: AnalysisRequest): Promise<StartedAnalysis> {
    this.assertTaking();
    const target = await this.requested(request);
    return this.run(request, target, this.turnFor(request, target));
  }

  /** An analysis from its turn on: the record of what runs, the clone, the project, and the run in the background. */
  private async run(request: AnalysisRequest, target: AnalysisTarget, turn: Promise<Turn>): Promise<StartedAnalysis> {
    const { release, waited } = await turn;
    // Said with nothing awaited since the turn was taken: at no moment does the server read as running and queuing nothing
    this.running = { projectId: '', name: target.name, trigger: request.trigger };
    this.asked = { request, target };
    const startedAt = nowISO();
    let includeReasoning = false;
    let cloned: string | null = null;
    let begunState: ServerState | null = null;
    try {
      // What waited its turn while the server began to close does not start
      this.assertTaking();
      // Recorded before any work: a restart from here on is closed as an interrupted run at the next boot
      // (boot-recovery.ts). The reasoning default is read once, here, for the run and its record alike
      const { analysedPath, name, branch } = target;
      const known = await recordAt(analysedPath);
      includeReasoning = known?.modelReads !== false && (request.includeReasoning ?? isExplained(known, await getAnalysisSettings()));
      await store.set<RunningAnalysis>(RUNNING_ANALYSES, analysedPath, { analysedPath, name, trigger: request.trigger, startedAt, includeReasoning, instance: INSTANCE });
      if (waited) await store.delete(WAITING_ANALYSES, waited);
      // A project the server has says that its analysis began before its repository is fetched: a clone can take minutes
      if (known) begunState = await this.begin(known, analysedPath, request.trigger, target.gitUrl ? 'Fetching the repository…' : undefined);
      if (target.gitUrl) cloned = await cloneFor(target.gitUrl, branch);
      const project = await ensureProjectRecord({ repository: target.gitUrl ?? analysedPath, branch, analysedPath, name: branch ? `${name} (${branch})` : name });
      begunState ??= await this.begin(project, analysedPath, request.trigger);
      const state = begunState;
      logger.info(`Analysis of ${project.name} started (${request.trigger})`);

      const clone = cloned;
      const done = inBackground(`Analysis of ${project.name}`, () => state.runAnalysis(request.analyzers, includeReasoning)
        .finally(async () => {
          // It completed while the server was closing: there is nothing to ask for again
          if (this.askAfterStop && state.getAnalysisStatus().phase === 'complete') await store.delete(WAITING_ANALYSES, this.askAfterStop);
          await this.ended(analysedPath, clone, release);
        }));
      return { project, state, done };
    } catch (err) {
      // Recorded while it still has the turn: the next analysis of the same project starts from a status that is not this one's
      await this.recordNotStarted(target, startedAt, includeReasoning, err);
      // What began and was not recorded as a failed run (the server is stopping) does not stay "starting"
      if (begunState && begunState.getAnalysisStatus().phase !== 'error') begunState.markAnalysisError(err instanceof Error ? err.message : String(err));
      await this.ended(target.analysedPath, cloned, release);
      throw err;
    }
  }

  /** A project's analysis begins: it is the one running, and its status says so from here on. */
  private async begin(project: ProjectRecord, analysedPath: string, trigger: AnalysisTrigger, message?: string): Promise<ServerState> {
    this.running = { projectId: project.id, name: project.name, trigger };
    const state = this.touch(analysedPath) ?? (await this.openState(analysedPath, project.name, project.repository));
    state.markAnalysisStarting(message);
    this.begun = true;
    return state;
  }

  /**
   * An analysis whose repository could not be fetched when its turn came is a
   * failed run in its project's history, whoever asked for it: the person
   * who asked may be gone by then, and the project's page is where they look.
   * A repository that has no project yet (a first analysis, asked for while
   * nothing ran) has nowhere to say it: its request was answered with the
   * reason.
   */
  private async recordNotStarted(target: AnalysisTarget, startedAt: string, includeReasoning: boolean, err: unknown): Promise<void> {
    if (!(err instanceof HttpError) || err.statusCode !== 422) return;
    try {
      const project = (await store.all<ProjectRecord>('projects')).find((p) => analysedPathOfProject(p) === target.analysedPath);
      if (!project) return;
      const state = this.touch(target.analysedPath) ?? (await this.openState(target.analysedPath, project.name, project.repository));
      await state.recordNotStarted(startedAt, includeReasoning, err);
    } catch (recording) {
      logger.warn(`Could not record that the analysis of ${target.name} did not start: ${recording instanceof Error ? recording.message : String(recording)}`);
    }
  }

  /**
   * Wait for this analysis's turn, counted in the queue while it waits. Checked and counted with
   * nothing awaited between, so two requests cannot both take the last place.
   */
  private async turnFor(request: AnalysisRequest, target: AnalysisTarget): Promise<Turn> {
    this.assertCanQueue();
    const { analysedPath } = target;
    const waits = turnIsTaken() || this.line.length > 0;
    this.line.push(analysedPath);
    const turn = turnInLine();
    // Recorded while it waits: a restart asks for it again
    const kept = waits ? this.keepWaiting(request, target) : Promise.resolve(null);
    const next = await turn;
    this.line.splice(this.line.indexOf(analysedPath), 1);
    this.turnOf = analysedPath;
    this.begun = false;
    const release = (): void => {
      this.turnOf = null;
      this.begun = false;
      next();
    };
    return { release, waited: await kept };
  }

  /** Record that an analysis waits, and where in the line; null for a schedule's and the server's own, which their next time asks for again. */
  private async keepWaiting(request: AnalysisRequest, { analysedPath, name }: AnalysisTarget, first = false): Promise<string | null> {
    if (request.trigger === 'schedule' || request.trigger === 'current') return null;
    const id = generateId();
    // No two of the same moment, so that the order they were asked in is the order they are read in
    this.lastPlace = Math.max(Date.now(), this.lastPlace + 1);
    const at = first ? 0 : this.lastPlace;
    try {
      await store.set<WaitingAnalysis>(WAITING_ANALYSES, id, { request, analysedPath, name, at, instance: INSTANCE });
      return id;
    } catch (err) {
      logger.warn(`Could not record that the analysis of ${name} waits; a restart would lose it: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /**
   * Ask again for the analyses that waited in a server process that has
   * stopped, and for the one a closing server stopped: each stands in line
   * again, in the order it was asked for, before the first one's repository is
   * fetched, so a server that stops soon after loses none. Returns the
   * analyzed paths asked for.
   */
  async askAgain(stillRunning: (instance: string | undefined) => boolean): Promise<Set<string>> {
    const left = (await store.entries<WaitingAnalysis>(WAITING_ANALYSES)).filter(([, waiting]) => !stillRunning(waiting.instance)).sort(([, a], [, b]) => a.at - b.at);
    const asked = new Set<string>();
    for (const [id, { request, analysedPath, name }] of left) {
      try {
        const target = await this.requested(request);
        // Taken, then asked for: of two servers starting, one asks
        if (this.stopping || !await store.delete(WAITING_ANALYSES, id)) continue;
        // Somebody may have asked for it since
        if (this.placeOf(target.analysedPath) === null) this.inLine(request, target, name);
        asked.add(analysedPath);
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        // Its project is gone, or its directory is no longer one the server may read
        await store.delete(WAITING_ANALYSES, id);
        logger.warn(`The analysis of ${name} that waited when the server stopped was not asked for again: ${err.message}`);
      }
    }
    return asked;
  }

  /**
   * The server is closing: no analysis starts from now on
   * (each is refused with 503 SERVER_STOPPING, a queued one when its turn
   * comes). What runs is stopped by the server's close, records how it ended,
   * and is asked for again when the server is back, before what waited behind
   * it: nothing of its own stopped it.
   */
  async stopTaking(): Promise<void> {
    this.stopping = true;
    this.askAfterStop = this.running && this.asked ? await this.keepWaiting(this.asked.request, this.asked.target, true) : null;
  }

  /** Analyses start again (a server starting in a process where another closed). */
  startTaking(): void {
    this.stopping = false;
    this.askAfterStop = null;
  }

  /** @throws {HttpError} 503 SERVER_STOPPING once the server is closing. */
  private assertTaking(): void {
    if (this.stopping) throw new HttpError(503, 'The server is stopping; run this again once it is back.', 'SERVER_STOPPING');
  }

  /** An analysis that had its turn ended: its clone goes, its record clears, and the next one runs. */
  private async ended(analysedPath: string, cloned: string | null, release: () => void): Promise<void> {
    if (cloned) await removeClone(cloned);
    await this.finished(analysedPath);
    release();
  }

  /** An analysis ended (recorded in its history, or refused before it ran): nothing runs, and nothing is left to recover. */
  private async finished(analysedPath: string): Promise<void> {
    this.running = null;
    this.asked = null;
    await store.delete(RUNNING_ANALYSES, analysedPath).catch((err: unknown) => logger.warn(`Could not clear the record of the running analysis: ${err instanceof Error ? err.message : String(err)}`));
  }

  /**
   * Delete a project and everything recorded about it: results, history,
   * outcomes, knowledge graph, exports, and its schedules with their reports.
   * Refused while it is being analyzed or waits to be (its turn would record it again).
   */
  async forget(record: ProjectRecord): Promise<void> {
    if (this.running?.projectId === record.id || this.isWaiting(record)) {
      throw new HttpError(409, `${record.name} is being analyzed, or waits to be; delete it when the analysis finishes.`, 'ANALYSIS_RUNNING');
    }
    const analysedPath = analysedPathOfProject(record);
    const open = this.open.get(analysedPath);
    if (open) {
      this.open.delete(analysedPath);
      await open.dispose();
    }
    for (const table of KEPT_BY_PATH) await store.delete(table, analysedPath);
    await settleFolder(analysedPath, record.repository);
    letGo(analysedPath);
    // What is in a person's own folder is theirs, and read by what else analyzes it there: it stays
    if (!folderOf(analysedPath)) {
      const graph = projectGraphPath(analysedPath);
      if (graph !== ':memory:') for (const suffix of ['', '-wal', '-shm']) await rm(graph + suffix, { force: true });
      // The facts its files gave go with it
      const facts = projectFactCachePath(analysedPath);
      if (facts) await rm(facts, { force: true });
    }
    await store.delete(LOOKS, record.id);
    await deleteProductionSource(record.id);
    await forgetIssuesOf(record.id);
    await stopPullRequests(record.id);
    await forgetConversationsAbout(record.id);
    await forgetFixesOf(record.id);
    // A schedule belongs to its project: it goes with it, with every report it wrote
    for (const [id, schedule] of await store.entries<{ projectId: string }>('schedules')) {
      if (schedule.projectId === record.id) await store.delete('schedules', id);
    }
    for (const [id, run] of await store.entries<{ project: { id: string }; files: Array<{ format: string }> }>('schedule_runs')) {
      if (run.project.id !== record.id) continue;
      for (const file of run.files) await store.delete('schedule_files', `${id}:${file.format}`);
      await store.delete('schedule_runs', id);
    }
    await store.delete('projects', record.id);
    logger.info(`Deleted project ${record.name} and its recorded data`);
  }

  /**
   * Whether another address is where a project's repository now lives: a
   * repository that was renamed, transferred or moved is the same one. Shown
   * by what the two addresses answer, never by their names: the same branches
   * at the same commits; or, when the old address no longer answers, a branch
   * of the new one at the commit the project last analyzed.
   */
  async sameRepository(record: ProjectRecord, repository: string, heads: (address: string) => Promise<Map<string, string>> = repositoryHeads): Promise<boolean> {
    const there = await heads(repository).catch(() => new Map<string, string>());
    if (there.size === 0) return false;
    const here = await heads(record.repository).catch(() => undefined);
    if (here && here.size > 0) return here.size === there.size && [...here].every(([branch, commit]) => there.get(branch) === commit);
    const last = (await store.get<AnalysisCache>('analysis_cache', analysedPathOfProject(record)))?.commit;
    return last !== undefined && [...there.values()].includes(last);
  }

  /**
   * File a project under the address its repository moved to. Everything
   * recorded about it is kept: results, decisions, history, outcomes and
   * knowledge graph are what `forget` erases, and each is carried here.
   * Refused while it is being analyzed or waiting to be.
   */
  async moveTo(record: ProjectRecord, repository: string): Promise<ProjectRecord> {
    if (this.running?.projectId === record.id || this.isWaiting(record)) {
      throw new HttpError(409, `${record.name} is being analyzed; change its address when the analysis finishes.`, 'ANALYSIS_RUNNING');
    }
    const from = analysedPathOfProject(record);
    const to = analysedPathOf(repository, record.branch ?? null);
    const moved: ProjectRecord = { ...record, repository, updatedAt: nowISO() };
    if (from === to) {
      await store.set('projects', moved.id, moved);
      return moved;
    }
    const open = this.open.get(from);
    if (open) {
      this.open.delete(from);
      await open.dispose();
    }
    // Copies first, the record next, the old entries last: stopped anywhere, the project still reads whole
    for (const table of KEPT_BY_PATH) {
      const kept = await store.get<unknown>(table, from);
      if (kept !== null) await store.set(table, to, kept);
    }
    await Promise.all([settleFolder(from, record.repository), settleFolder(to, repository)]);
    // A person's own folder took its graph along when it was moved
    const [graphFrom, graphTo] = [projectGraphPath(from), projectGraphPath(to)];
    if (graphFrom !== ':memory:' && !folderOf(from)) {
      for (const suffix of ['', '-wal', '-shm']) await rename(graphFrom + suffix, graphTo + suffix).catch(() => undefined); // none yet: the next analysis writes it
    }
    // Its files' facts follow it (they are kept by path and content, both unchanged by the move)
    const [factsFrom, factsTo] = [projectFactCachePath(from), projectFactCachePath(to)];
    if (factsFrom && factsTo) await rename(factsFrom, factsTo).catch(() => undefined); // none yet: the next analysis writes them
    await store.set('projects', moved.id, moved);
    for (const table of KEPT_BY_PATH) await store.delete(table, from);
    logger.info(`Project ${record.name} follows its repository to ${repository}`);
    return moved;
  }

  /** Close every open state (shutdown, tests). Stored results are kept. */
  async closeAll(): Promise<void> {
    // Each one closed even when another fails to; the first failure is reported once all have settled
    const closed = await Promise.allSettled([...this.open.values()].map((state) => state.dispose()));
    this.open.clear();
    const failed = closed.find((c): c is PromiseRejectedResult => c.status === 'rejected');
    if (failed) throw failed.reason;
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
    try {
      await state.initialize(analysedPath, name || path.basename(analysedPath), repository);
    } catch (err) {
      await state.dispose(); // the graph it opened is closed: whoever asks next opens the project again
      throw err;
    }
    this.open.set(analysedPath, state);
    for (const [key, candidate] of this.open) {
      if (this.open.size <= MAX_OPEN) break;
      if (key === analysedPath || candidate.getAnalysisStatus().phase === 'collecting' || candidate.getAnalysisStatus().phase === 'analyzing') continue;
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

/** The project state a request reads: the one named by `?project=`, or the server's only project. */
export function projectState(request: FastifyRequest): Promise<ServerState> {
  return projects.resolve(request.projectSelector);
}
