/**
 * @module server/routes/connections
 *
 * The systems a team works in, where the product works with it (admin): an
 * account in each, and for each project its opportunities worked as issues
 * and its proven fixes opened for review, each turned on by itself:
 *
 * - GET    /api/v1/connections                                 the systems there are, the accounts (never a token), and every project:
 *                                                              its repository, and what is turned on for it
 * - PUT    /api/v1/connections/accounts                        save a token { system, host, token, email?, api_url? }, once the system says whose it is
 * - DELETE /api/v1/connections/accounts?system=&host=          remove it
 * - GET    /api/v1/connections/places?system=&host=            where its issues can go (Jira's projects, Linear's teams)
 * - PUT    /api/v1/connections/projects/:project               turn on or off { issues?, issues_in?, pull_requests? }; with issues on, the
 *                                                              opportunities already taken on get theirs
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { inTextOrder, type Opportunity } from '#core';
import { accountFor, asking, deleteAccount, listAccounts, repositoryAt, saveAccount, type AccountListed } from '../connections/accounts.js';
import { disableTracking, enableTracking, linksByProject, listTracking, syncTracking, trackedWith, trackerGap, type IssueLink, type IssueTracking } from '../connections/issues.js';
import { allowPullRequests, listAllowed, stopPullRequests, type PullRequestsAllowed } from '../connections/pull-requests.js';
import type { Place, Reviews, SystemId } from '../connections/system.js';
import { SYSTEMS, systemOf } from '../connections/systems.js';
import { normalizeHost } from '../git-credentials.js';
import { HttpError } from '../http-error.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import { projects } from '../project-states.js';
import { allDecided, type Decided } from '../standings.js';
import { store } from '../store.js';

/** A project's opportunities as its last analysis and the decisions since left them (read when called, ranked), and the commit analyzed. */
async function opportunitiesOf(record: ProjectRecord): Promise<{ opportunities: () => readonly Opportunity[]; commit: string | undefined }> {
  const state = await projects.stateOf(record);
  const initialized = state.isInitialized();
  return { opportunities: () => (initialized ? state.getOpportunities().list({}) : []), commit: initialized ? state.getAnalysisCache()?.commit : undefined };
}

/** Everything that is turned on, read once for however many projects are shown. */
interface TurnedOn {
  accounts: readonly AccountListed[];
  issues: ReadonlyMap<string, IssueTracking>;
  pullRequests: ReadonlyMap<string, PullRequestsAllowed>;
  links: ReadonlyMap<string, ReadonlyMap<string, IssueLink>>;
  /** What was decided in each project, kept apart: no project is opened to list them. */
  decided: (project: ProjectRecord) => readonly Decided[];
}

async function turnedOn(): Promise<TurnedOn> {
  const [accounts, tracked, allowed, links, decided] = await Promise.all([listAccounts(), listTracking(), listAllowed(), linksByProject(), allDecided()]);
  return { accounts, decided, issues: new Map(tracked.map((t) => [t.projectId, t])), pullRequests: new Map(allowed.map((a) => [a.projectId, a])), links };
}

/** A system that can be connected. */
export interface SystemOffered {
  id: SystemId;
  name: string;
  /** Its host, when it is the same for everybody; null where each customer has their own. */
  home: string | null;
  /** What a customer's own host is called, for one to be told how to write it. */
  example: string | null;
  /** Nobody has a host of their own of it: there is none to ask for. */
  is_one_host: boolean;
  asks_email: boolean;
  /** Where a token is made, with `{host}` for the host. */
  token_page: string;
  /** What a token has to be allowed, by what it is used for; null for what it does not do. */
  needs: { issues: string | null; pull_requests: string | null };
  /** What it calls a change put up for review; null for one that only tracks work. */
  calls: Reviews['calls'] | null;
  /** Its issues are in places of their own, and not in a project's repository. */
  has_places: boolean;
}

/** Whether something is turned on for a project, since when and by whom. */
export interface UseOfProject {
  on: boolean;
  since: string | null;
  by: string | null;
}

/** A project's opportunities worked as issues. */
export interface IssuesOfProject extends UseOfProject {
  /** Where they go; null while nothing was chosen and its repository has no tracker that is connected. */
  place: Place | null;
  /** Where its repository's own system tracks its work; null for one in none, and for a system that tracks none. */
  own: Place | null;
  /** The last call that failed; null once one works. */
  last_error: { at: string; message: string } | null;
  /** What the issues do not say yet: those that turning this on opens or reopens. */
  to_open: number;
  /** And those it closes. */
  to_close: number;
  /** Whether anyone can read that place, as last asked; null before it was. */
  public: boolean | null;
  /** Security and privacy opportunities taken on that are not opened as issues: anyone reads the place, or that was not asked yet. */
  withheld: number;
  open: number;
  closed: number;
}

/** A project, its repository where that can be connected, and what is turned on for it there. */
export interface ProjectConnected {
  project_id: string;
  project: string;
  slug: string;
  /** Its repository, in a system that can be connected; null for one that is in none. */
  repository: Place | null;
  /** Its address, as the project has it. */
  address: string;
  issues: IssuesOfProject;
  /** Whether analysts can open a proven fix for review. */
  pull_requests: UseOfProject;
}

/** A project as it is once something was turned on or off for it. */
export interface ProjectTurned extends ProjectConnected {
  /** Issues brought up to date by it. */
  changed: number;
  /** What stopped that; null when nothing did. */
  error: string | null;
}

const offered = (): SystemOffered[] => SYSTEMS.map((s) => ({
  id: s.id, name: s.name, home: s.home ?? null, example: s.example ?? null, is_one_host: s.isOneHost === true, asks_email: s.asksEmail === true,
  token_page: s.tokenPage('{host}'), needs: { issues: s.needs.issues ?? null, pull_requests: s.needs.reviews ?? null },
  calls: s.reviews?.calls ?? null, has_places: s.issues?.places !== undefined,
}));

function rowOf(record: ProjectRecord, { accounts, issues, pullRequests, links: all, decided }: TurnedOn): ProjectConnected {
  const [tracking, allowed, links] = [issues.get(record.id), pullRequests.get(record.id), all.get(record.id) ?? new Map<string, IssueLink>()];
  const repository = repositoryAt(record.repository, accounts);
  const own = repository && systemOf(repository.system).issues ? trackedWith(repository) : null;
  const place = tracking?.place ?? own;
  const isPublic = tracking ? tracking.public : null;
  const gap = trackerGap(links, decided(record), { isPublic, keepsPrivate: place !== null && systemOf(place.system).issues?.keepsPrivate === true });
  const inState = (state: IssueLink['state']): number => [...links.values()].filter((l) => l.state === state).length;
  return {
    project_id: record.id, project: record.name, slug: record.slug, repository, address: record.repository,
    issues: {
      on: tracking !== undefined, since: tracking?.enabledAt ?? null, by: tracking?.enabledBy ?? null, place, own, last_error: tracking?.lastError ?? null,
      to_open: gap.open, to_close: gap.close, public: isPublic, withheld: gap.withheld,
      open: inState('open'), closed: inState('closed'),
    },
    pull_requests: { on: allowed !== undefined, since: allowed?.enabledAt ?? null, by: allowed?.enabledBy ?? null },
  };
}

interface AccountAt { system: string; host: string }

/** The system and the host an address names. @throws {HttpError} 400 for what is neither */
function accountAt({ system, host: asked }: AccountAt): { system: SystemId; host: string } {
  const known = SYSTEMS.find((s) => s.id === system);
  const host = (known?.hostOf ?? normalizeHost)(asked);
  if (!known || !host) throw new HttpError(400, known ? `"${asked}" is no host name (it is written ${known.home ?? known.example ?? 'host.example.com'}).` : `"${system}" cannot be connected: ${SYSTEMS.map((s) => s.id).join(', ')} can.`, 'NOT_CONNECTABLE');
  return { system: known.id, host };
}

const ACCOUNT_AT = {
  type: 'object', required: ['system', 'host'], additionalProperties: false,
  properties: { system: { type: 'string', minLength: 1, maxLength: 40 }, host: { type: 'string', minLength: 1, maxLength: 300 } },
} as const;

const PLACE = {
  type: 'object', required: ['system', 'host', 'at'], additionalProperties: false,
  properties: {
    system: { type: 'string', enum: SYSTEMS.filter((s) => s.issues).map((s) => s.id) },
    host: { type: 'string', minLength: 1, maxLength: 300 },
    at: { type: 'string', minLength: 1, maxLength: 500, description: 'What the system calls it: `owner/name`, a Jira project\'s key, a Linear team\'s id' },
  },
} as const;

export async function registerConnectionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/connections', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const [on, records] = await Promise.all([turnedOn(), store.all<ProjectRecord>('projects')]);
    const rows = records.sort((a, b) => inTextOrder(a.name, b.name)).map((record) => rowOf(record, on));
    return reply.send({ data: { systems: offered(), accounts: [...on.accounts], projects: rows } });
  });

  app.put<{ Body: AccountAt & { token: string; email?: string; api_url?: string } }>('/api/v1/connections/accounts', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', required: ['system', 'host', 'token'], additionalProperties: false,
        properties: {
          system: { type: 'string', enum: SYSTEMS.map((s) => s.id) },
          host: { type: 'string', minLength: 1, maxLength: 300, description: 'Its host: `github.com`, `your-team.atlassian.net`; for Azure DevOps with the organization, `dev.azure.com/your-organization`' },
          token: { type: 'string', minLength: 8, maxLength: 4096, pattern: '^\\S+$', description: 'What it has to be allowed is in `needs` of its system' },
          email: { type: 'string', minLength: 3, maxLength: 254, pattern: '^[^\\s@:]+@[^\\s@:]+$', description: 'Of the token\'s account, where the system signs with it (Jira)' },
          api_url: { type: 'string', maxLength: 500, pattern: '^https?://[^\\s@]+$', description: 'Its API, when it is not at its usual address' },
        },
      },
    },
  }, async (request, reply) => {
    const at = accountAt(request.body);
    request.changedResources = [at.host];
    const { token, email, api_url: apiUrl } = request.body;
    if (systemOf(at.system).asksEmail && !email) throw new HttpError(400, `${systemOf(at.system).name} takes a token with the e-mail address of its account: give that too.`, 'EMAIL_MISSING');
    const { user } = request as typeof request & { user: AuthUser };
    return reply.send({ data: await saveAccount({ ...at, token, ...(email ? { email } : {}), ...(apiUrl ? { apiUrl: apiUrl.replace(/\/+$/, '') } : {}) }, user.username ?? user.id) });
  });

  app.delete<{ Querystring: AccountAt }>('/api/v1/connections/accounts', { preHandler: [authMiddleware], schema: { querystring: ACCOUNT_AT } }, async (request, reply) => {
    const { system, host } = accountAt(request.query);
    request.changedResources = [host];
    if (!(await deleteAccount(system, host))) return reply.status(404).send({ error: 'Not Found', message: 'No token for that host.' });
    return reply.status(204).send();
  });

  app.get<{ Querystring: AccountAt }>('/api/v1/connections/places', { preHandler: [authMiddleware], schema: { querystring: ACCOUNT_AT } }, async (request, reply) => {
    const at = accountAt(request.query);
    const places = await systemOf(at.system).issues?.places?.(asking(await accountFor(at))) ?? [];
    const data: Place[] = places.map((p) => ({ ...at, ...p }));
    return reply.send({ data, total: data.length });
  });

  app.put<{ Params: { project: string }; Body: { issues?: boolean; issues_in?: Pick<Place, 'system' | 'host' | 'at'>; pull_requests?: boolean } }>('/api/v1/connections/projects/:project', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', minProperties: 1, additionalProperties: false,
        properties: {
          issues: { type: 'boolean', description: 'Work its opportunities as issues' },
          issues_in: { ...PLACE, description: 'Where its issues go, which turns them on; left out, its repository\'s own tracker, or where they go already' },
          pull_requests: { type: 'boolean', description: 'Let analysts open a fix the rules proved for review' },
        },
      },
    },
  }, async (request, reply) => {
    const project = await findProject(request.params.project);
    if (!project) return reply.status(404).send({ error: 'Not Found', message: `No project "${request.params.project}".`, code: 'UNKNOWN_PROJECT' });
    const { user } = request as typeof request & { user: AuthUser };
    const by = user.username ?? user.id;
    const { issues, issues_in: chosen, pull_requests: pullRequests } = request.body;
    if (pullRequests === true) await allowPullRequests(project, by);
    if (pullRequests === false) await stopPullRequests(project.id);
    if (issues === false) await disableTracking(project.id);
    let synced: { changed: number; error: string | null } = { changed: 0, error: null };
    if (issues !== false && (issues === true || chosen)) {
      await enableTracking(project, by, chosen && { ...accountAt(chosen), at: chosen.at });
      // What was decided before this was turned on, or while it was off, is said in the tracker now
      const { opportunities, commit } = await opportunitiesOf(project);
      synced = await syncTracking(project, opportunities, commit);
    }
    const data: ProjectTurned = { ...rowOf(project, await turnedOn()), ...synced };
    return reply.send({ data });
  });
}
