/**
 * @module @recurrsive/server/routes/connections
 *
 * The services Recurrsive works with on a team's behalf (admin). Today
 * GitHub, where a project's opportunities are worked as issues and a proven
 * fix is opened as a pull request, each turned on by itself:
 *
 * - GET    /api/v1/connections/github                      hosts with a token (never the token), and every project: its repository there,
 *                                                          and what is turned on for it
 * - PUT    /api/v1/connections/github/hosts/:host          save the host's token { token, api_url? }
 * - DELETE /api/v1/connections/github/hosts/:host          remove it
 * - PUT    /api/v1/connections/github/projects/:project    turn on or off { issues?, pull_requests? }; with issues on, the
 *                                                          opportunities already taken on get theirs
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { inTextOrder, type Opportunity } from '@recurrsive/core';
import { deleteToken, gitHubRepositoryOf, listHosts, setToken } from '../connections/github.js';
import { disableTracking, enableTracking, linksByProject, listTracking, syncTracking, trackerGap, type IssueLink, type IssueTracking } from '../connections/issues.js';
import { allowPullRequests, listAllowed, nameOf, stopPullRequests, type PullRequestsAllowed } from '../connections/pull-requests.js';
import { normalizeHost } from '../git-credentials.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';

/** A project's opportunities as its last analysis and the decisions since left them (read when called, ranked), and the commit analyzed. */
async function opportunitiesOf(record: ProjectRecord): Promise<{ opportunities: () => readonly Opportunity[]; commit: string | undefined }> {
  const state = await projects.stateOf(record);
  const initialized = state.isInitialized();
  return { opportunities: () => (initialized ? state.getOpportunities().list({}) : []), commit: initialized ? state.getAnalysisCache()?.commit : undefined };
}

/** Everything that is turned on, read once for however many projects are shown. */
interface TurnedOn {
  issues: ReadonlyMap<string, IssueTracking>;
  pullRequests: ReadonlyMap<string, PullRequestsAllowed>;
  links: ReadonlyMap<string, ReadonlyMap<string, IssueLink>>;
}

async function turnedOn(): Promise<TurnedOn> {
  const [tracked, allowed, links] = await Promise.all([listTracking(), listAllowed(), linksByProject()]);
  return { issues: new Map(tracked.map((t) => [t.projectId, t])), pullRequests: new Map(allowed.map((a) => [a.projectId, a])), links };
}

/** Whether something is turned on for a project, since when and by whom. */
export interface OnGitHub {
  on: boolean;
  since: string | null;
  by: string | null;
}

/** A project's opportunities worked as issues. */
export interface IssuesOnGitHub extends OnGitHub {
  /** The last call that failed; null once one works. */
  last_error: { at: string; message: string } | null;
  /** What the issues do not say yet: those that turning this on opens or reopens. */
  to_open: number;
  /** And those it closes. */
  to_close: number;
  /** Whether anyone can read the repository, as last read; null before it was. */
  public: boolean | null;
  /** Security and privacy opportunities taken on that are not opened as issues: the repository is public, or that was not read yet. */
  withheld: number;
  open: number;
  closed: number;
}

/** A project, its repository on GitHub, and what is turned on for it there. */
export interface ProjectOnGitHub {
  project_id: string;
  project: string;
  slug: string;
  /** `owner/name`; null for a repository that is not on a GitHub host. */
  repository: string | null;
  host: string | null;
  issues: IssuesOnGitHub;
  /** Whether analysts can open a proven fix as a pull request. */
  pull_requests: OnGitHub;
}

/** A project as it is once something was turned on or off for it. */
export interface TurnedOnGitHub extends ProjectOnGitHub {
  /** Issues brought up to date by it. */
  changed: number;
  /** What stopped that; null when nothing did. */
  error: string | null;
}

async function rowOf(record: ProjectRecord, { issues, pullRequests, links: all }: TurnedOn): Promise<ProjectOnGitHub> {
  const [tracking, allowed, links] = [issues.get(record.id), pullRequests.get(record.id), all.get(record.id) ?? new Map<string, IssueLink>()];
  const repository = gitHubRepositoryOf(record.repository);
  const gap = trackerGap(links, (await opportunitiesOf(record)).opportunities(), tracking ? tracking.public : null);
  const inState = (state: IssueLink['state']): number => [...links.values()].filter((l) => l.state === state).length;
  return {
    project_id: record.id, project: record.name, slug: record.slug,
    repository: repository && nameOf(repository), host: repository?.host ?? null,
    issues: {
      on: tracking !== undefined, since: tracking?.enabledAt ?? null, by: tracking?.enabledBy ?? null, last_error: tracking?.lastError ?? null,
      to_open: gap.open, to_close: gap.close,
      public: tracking ? tracking.public : null, withheld: gap.withheld,
      open: inState('open'), closed: inState('closed'),
    },
    pull_requests: { on: allowed !== undefined, since: allowed?.enabledAt ?? null, by: allowed?.enabledBy ?? null },
  };
}

export async function registerConnectionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/connections/github', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const [hosts, on, records] = await Promise.all([listHosts(), turnedOn(), store.all<ProjectRecord>('projects')]);
    const rows = await Promise.all(records.sort((a, b) => inTextOrder(a.name, b.name)).map((record) => rowOf(record, on)));
    return reply.send({ data: { hosts, projects: rows } });
  });

  app.put<{ Params: { host: string }; Body: { token: string; api_url?: string } }>('/api/v1/connections/github/hosts/:host', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', required: ['token'], additionalProperties: false,
        properties: {
          token: { type: 'string', minLength: 8, maxLength: 4096, description: 'Issues: read and write, to work opportunities as issues; Contents and Pull requests: read and write, to open fixes' },
          api_url: { type: 'string', maxLength: 500, pattern: '^https?://[^\\s@]+$', description: 'The API of a GitHub Enterprise server, when it is not at its usual address' },
        },
      },
    },
  }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host) return reply.status(400).send({ error: 'Bad Request', message: 'Not a host name (e.g. github.com or github.example.com).' });
    const { user } = request as typeof request & { user: AuthUser };
    return reply.send({ data: await setToken(host, request.body.token, user.username ?? user.id, request.body.api_url) });
  });

  app.delete<{ Params: { host: string } }>('/api/v1/connections/github/hosts/:host', { preHandler: [authMiddleware] }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host || !(await deleteToken(host))) return reply.status(404).send({ error: 'Not Found', message: 'No token for that host.' });
    return reply.status(204).send();
  });

  app.put<{ Params: { project: string }; Body: { issues?: boolean; pull_requests?: boolean } }>('/api/v1/connections/github/projects/:project', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', minProperties: 1, additionalProperties: false,
        properties: {
          issues: { type: 'boolean', description: 'Work its opportunities as issues' },
          pull_requests: { type: 'boolean', description: 'Let analysts open a fix the rules proved as a pull request' },
        },
      },
    },
  }, async (request, reply) => {
    const project = await findProject(request.params.project);
    if (!project) return reply.status(404).send({ error: 'Not Found', message: `No project "${request.params.project}".`, code: 'UNKNOWN_PROJECT' });
    const { user } = request as typeof request & { user: AuthUser };
    const by = user.username ?? user.id;
    const { issues, pull_requests: pullRequests } = request.body;
    if (pullRequests === true) await allowPullRequests(project, by);
    if (pullRequests === false) await stopPullRequests(project.id);
    if (issues === false) await disableTracking(project.id);
    let synced: { changed: number; error: string | null } = { changed: 0, error: null };
    if (issues === true) {
      await enableTracking(project, by);
      // What was decided before this was turned on, or while it was off, is said in the tracker now
      const { opportunities, commit } = await opportunitiesOf(project);
      synced = await syncTracking(project, opportunities, commit);
    }
    const data: TurnedOnGitHub = { ...(await rowOf(project, await turnedOn())), ...synced };
    return reply.send({ data });
  });
}
