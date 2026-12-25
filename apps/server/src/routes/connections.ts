/**
 * @module @recurrsive/server/routes/connections
 *
 * The services Recurrsive works with on a team's behalf (admin):
 *
 * - GET    /api/v1/connections/issues                      hosts with a token (never the token), and every project: where its issues
 *                                                          would go, whether they do, the last call that failed, what is taken on
 * - PUT    /api/v1/connections/issues/hosts/:host          save the host's token { token, api_url? }
 * - DELETE /api/v1/connections/issues/hosts/:host          remove it
 * - PUT    /api/v1/connections/issues/projects/:project    track a project's opportunities as issues, or stop { enabled }; turned on,
 *                                                          the opportunities already taken on get their issues
 *
 * @packageDocumentation
 */

import type { FastifyInstance, FastifyReply } from 'fastify';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { normalizeHost } from '../git-credentials.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import { projects } from '../project-states.js';
import { store } from '../store.js';
import {
  type IssueHost, IssueTrackingError, deleteIssueToken, disableTracking, enableTracking, issueRepositoryOf, linksByProject, listIssueHosts, listTracking,
  setIssueToken, syncTracking, trackerGap,
} from '../connections/issues.js';
import { inTextOrder } from '@recurrsive/core';

/** A project's opportunities as its last analysis and the decisions since left them (read when called, ranked), and the commit analyzed. */
async function opportunitiesOf(record: ProjectRecord) {
  const state = await projects.stateOf(record);
  const initialized = state.isInitialized();
  return { opportunities: () => (initialized ? state.getOpportunities().list({}) : []), commit: initialized ? state.getAnalysisCache()?.commit : undefined };
}

/** A host's token as it is listed: whose it is and since when, never the token. */
interface IssueHostView { host: string; api_url: string; created_at: string; created_by: string }

const hostJson = (h: IssueHost): IssueHostView => ({ host: h.host, api_url: h.apiUrl, created_at: h.createdAt, created_by: h.createdBy });

function refused(reply: FastifyReply, err: unknown): FastifyReply {
  if (err instanceof IssueTrackingError) {
    const error = { 400: 'Bad Request', 409: 'Conflict', 422: 'Unprocessable Entity' }[err.statusCode];
    return reply.status(err.statusCode).send({ error, message: err.message, code: err.code });
  }
  throw err;
}

export async function registerConnectionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/connections/issues', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const [hosts, tracked, allLinks, records] = await Promise.all([listIssueHosts(), listTracking(), linksByProject(), store.all<ProjectRecord>('projects')]);
    const tracking = new Map(tracked.map((t) => [t.projectId, t]));
    const rows = await Promise.all(records.sort((a, b) => inTextOrder(a.name, b.name)).map(async (record) => {
      const t = tracking.get(record.id);
      const repository = t?.repository ?? issueRepositoryOf(record.repository);
      const links = allLinks.get(record.id) ?? new Map();
      const { opportunities } = await opportunitiesOf(record);
      const gap = trackerGap(links, opportunities(), t ? t.public : null);
      return {
        project_id: record.id, project: record.name, slug: record.slug,
        repository: repository ? `${repository.owner}/${repository.name}` : null, host: repository?.host ?? null,
        tracked: Boolean(t), enabled_at: t?.enabledAt ?? null, enabled_by: t?.enabledBy ?? null, last_error: t?.lastError ?? null,
        // What the tracker does not yet say: the issues turning tracking on opens or reopens, and closes
        to_open: gap.open, to_close: gap.close,
        // Security and privacy opportunities kept out of a public repository's issues (or of one whose visibility is not read yet)
        public: t ? t.public : null, withheld: gap.withheld,
        open_issues: [...links.values()].filter((l) => l.state === 'open').length,
        closed_issues: [...links.values()].filter((l) => l.state === 'closed').length,
      };
    }));
    return reply.send({ data: { hosts: hosts.map(hostJson), projects: rows } });
  });

  app.put<{ Params: { host: string }; Body: { token: string; api_url?: string } }>('/api/v1/connections/issues/hosts/:host', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', required: ['token'], additionalProperties: false,
        properties: { token: { type: 'string', minLength: 8, maxLength: 4096, description: 'One that can read and write issues' }, api_url: { type: 'string', maxLength: 500, pattern: '^https?://[^\\s@]+$', description: 'The API of a GitHub Enterprise server, when it is not at its usual address' } },
      },
    },
  }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host) return reply.status(400).send({ error: 'Bad Request', message: 'Not a host name (e.g. github.com or github.example.com).' });
    const user = (request as typeof request & { user: AuthUser }).user;
    const saved = await setIssueToken(host, request.body.token, user.username ?? user.id, request.body.api_url);
    return reply.send({ data: hostJson(saved) });
  });

  app.delete<{ Params: { host: string } }>('/api/v1/connections/issues/hosts/:host', { preHandler: [authMiddleware] }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host || !(await deleteIssueToken(host))) return reply.status(404).send({ error: 'Not Found', message: 'No token for that host.' });
    return reply.status(204).send();
  });

  app.put<{ Params: { project: string }; Body: { enabled: boolean } }>('/api/v1/connections/issues/projects/:project', {
    preHandler: [authMiddleware],
    schema: { body: { type: 'object', required: ['enabled'], additionalProperties: false, properties: { enabled: { type: 'boolean' } } } },
  }, async (request, reply) => {
    const project = await findProject(request.params.project);
    if (!project) return reply.status(404).send({ error: 'Not Found', message: `No project "${request.params.project}".`, code: 'UNKNOWN_PROJECT' });
    if (!request.body.enabled) {
      await disableTracking(project.id);
      return reply.send({ data: { project_id: project.id, enabled: false } });
    }
    const user = (request as typeof request & { user: AuthUser }).user;
    try {
      const tracking = await enableTracking(project, user.username ?? user.id);
      const { host, owner, name } = tracking.repository;
      // What was decided before tracking was turned on, or while it was off, is said in the tracker now
      const { opportunities, commit } = await opportunitiesOf(project);
      const synced = await syncTracking(project, opportunities, commit);
      return reply.send({ data: { project_id: project.id, enabled: true, repository: `${owner}/${name}`, host, changed: synced.changed, error: synced.error } });
    } catch (err) {
      return refused(reply, err);
    }
  });
}
