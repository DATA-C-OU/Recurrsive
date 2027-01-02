/**
 * @module server/routes/push-hook
 *
 * Re-analysis on push (see ../push-hook.ts).
 *
 * - GET    /api/v1/push-hook              whether it is on, and what to enter in each git host (admin)
 * - POST   /api/v1/push-hook/secret       generate a new secret, returned once (admin)
 * - DELETE /api/v1/push-hook              turn it off (admin)
 * - GET    /api/v1/push-hook/deliveries   recent deliveries and what was done (admin)
 * - POST   /api/v1/hooks/push             a git host's delivery (public, proven by the secret)
 * - POST   /api/v1/hooks/github           the same, at the address GitHub was given before there were others
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { PUSH_HOSTS, createLogger, generateId, hostedRepository, nowISO, type PushHostId } from '#core';
import { engineVersion } from '#engine';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { defaultBranchOf } from '../checkout.js';
import { store } from '../store.js';
import { projects } from '../project-states.js';
import { HttpError } from '../http-error.js';
import { inBackground } from '../background.js';
import { INSTANCE } from '../instance.js';
import type { ProjectRecord } from '../project-records.js';
import {
  disablePushHook, projectsOfRepository, pushHookInfo, pushSecret, recentDeliveries, recordDelivery, rotatePushSecret, updateDelivery,
  type PushDelivery, type PushHookInfo,
} from '../push-hook.js';
import { hostOf, pushHost, type Told } from '../push-hosts.js';

const logger = createLogger({ context: { component: 'server:push-hook' } });

const HOOK_PATH = '/api/v1/hooks/push';
const FIRST_HOOK_PATH = '/api/v1/hooks/github';

/** What to enter in a git host for it to tell this server of a push. */
export interface PushHostToTell {
  id: PushHostId;
  name: string;
  /** Where in it, as its own pages call it. */
  where: string;
  /** Each field with what goes in it: `{url}` is this server's address, `{secret}` the secret. */
  enters: Array<{ field: string; value: string }>;
  /** How many projects here are on it, by their addresses. */
  projects: number;
}

/** Re-analysis on push as every route gives it. */
export interface PushHookView extends PushHookInfo {
  path: string;
  /** Where deliveries go; null while this server's public address is not set. */
  url: string | null;
  hosts: PushHostToTell[];
}

async function hookView(): Promise<PushHookView> {
  const base = process.env['PUBLIC_URL']?.replace(/\/+$/, '');
  const on = (await store.all<ProjectRecord>('projects')).map((p) => hostedRepository(p.repository)?.kind);
  const hosts = PUSH_HOSTS.map(({ id, names }) => {
    const { where, enters } = pushHost(id);
    return { id, name: names.join(' or '), where, enters: [...enters], projects: on.filter((kind) => kind === id).length };
  });
  return { ...(await pushHookInfo()), path: HOOK_PATH, url: base ? `${base}${HOOK_PATH}` : null, hosts };
}

const BRANCH = 'refs/heads/';

/**
 * Of a repository's projects, those a push is of: each tracks a branch of
 * its own, or the repository's default one, which is asked of the repository
 * where the host does not say it. Where that is not known, a push is taken
 * to be of it: an analysis more is no harm, and one that is missing is.
 */
async function tracking(of: readonly ProjectRecord[], branches: readonly string[], defaultBranch: string | null): Promise<ProjectRecord[]> {
  const unnamed = of.find((p) => !p.branch);
  const its = defaultBranch ?? (unnamed ? await defaultBranchOf(unnamed.repository) : null);
  return of.filter((p) => { const branch = p.branch ?? its; return !branch || branches.includes(branch); });
}

/** What a push asks for: the projects it is of, with those to analyze, or why it is of none. */
async function asked({ what, event, repository, refs }: Told): Promise<{ of: ProjectRecord[]; behind: ProjectRecord[] } | { ignored: string }> {
  if (what === 'test') return { ignored: 'Ping received: deliveries reach this server and are verified.' };
  if (what === 'other') return { ignored: `Only push events start analyses (got ${event}).` };
  const moved = refs.filter((r) => r.ref.startsWith(BRANCH));
  if (moved.length === 0) return { ignored: `Only pushes to branches are analyzed (got ${refs[0]?.ref ?? 'no ref'}).` };
  const pushed = moved.filter((r) => !r.isDeleted);
  if (pushed.length === 0) return { ignored: 'The branch was deleted.' };
  const name = repository.name ?? repository.addresses[0] ?? 'that is not named';
  const here = projectsOfRepository(await store.all<ProjectRecord>('projects'), repository.addresses);
  if (here.length === 0) return { ignored: `No project here has the repository ${name}; add it under Projects first.` };
  const branches = pushed.map((r) => r.ref.slice(BRANCH.length));
  const its = await tracking(here, branches, repository.defaultBranch);
  if (its.length === 0) return { ignored: `No project here tracks the branch ${branches.join(' or ')} in ${name}.` };
  // The server looked by itself first, or the host tells of it twice
  const behind = its.filter((p) => p.engineVersion !== engineVersion() || !pushed.some((r) => r.commit !== null && r.commit === p.commit));
  return { of: its, behind };
}

/** Take what a git host tells: proven, read, recorded, and acted on once. */
async function take(request: FastifyRequest, reply: FastifyReply) {
  const raw = typeof request.body === 'string' ? request.body : '';
  const secret = await pushSecret();
  if (!secret) return reply.status(404).send({ error: 'Not Found', message: 'Re-analysis on push is not turned on for this server.' });
  const host = hostOf(request.headers);
  if (!host?.isProven(secret, raw, request.headers)) {
    logger.warn(`Rejected a push delivery ${host ? `in the way of ${host.id} ` : ''}that does not prove it has the secret`);
    return reply.status(401).send({ error: 'Unauthorized', message: 'Its signature or token does not match the secret of this server.' });
  }
  request.changedResources = [PUSH_HOSTS.find(({ id }) => id === host.id)!.names.join(' or ')];

  let sent: unknown;
  try {
    sent = JSON.parse(raw);
  } catch {
    return reply.status(400).send({ error: 'Bad Request', message: 'The body is not JSON.' });
  }
  const told = host.reads(request.headers, sent);
  const delivery: PushDelivery = {
    id: told.delivery ?? generateId(), at: nowISO(), host: host.id, event: told.event,
    repository: told.repository.name ?? told.repository.addresses[0] ?? null,
    ref: told.refs[0]?.ref ?? null,
    result: 'ignored', message: '', projects: [], instance: INSTANCE,
  };

  /** Record the delivery, then act (only the first time it is seen). */
  const answer = async (status: 200 | 202 | 429, result: PushDelivery['result'], message: string, act?: () => void) => {
    Object.assign(delivery, { result, message });
    if (!(await recordDelivery(delivery))) return reply.status(200).send({ result: 'duplicate', message: 'This delivery was already handled.' });
    act?.();
    return reply.status(status).send({ result, message, projects: delivery.projects });
  };

  const its = await asked(told);
  if ('ignored' in its) return answer(200, 'ignored', its.ignored);
  delivery.projects = its.of.map((p) => ({ id: p.id, name: p.name }));
  const named = (of: readonly ProjectRecord[]): string => of.map((p) => p.name).join(', ');
  if (its.behind.length === 0) return answer(200, 'analyzed', `${named(its.of)}: analyzed at this commit already.`);
  const toQueue = its.behind.filter((p) => !projects.isWaiting(p));
  if (toQueue.length === 0) return answer(202, 'already_queued', `An analysis of ${named(its.behind)} is already waiting; it will include this push.`);
  try {
    projects.assertCanQueue();
  } catch (err) {
    if (err instanceof HttpError) return answer(429, 'failed', `Not queued: ${err.message}`);
    throw err;
  }

  // Queued: the delivery is answered now, the analyses run when their turn comes, and the delivery
  // says how they ended (a restart before then closes it as interrupted, at the next boot)
  return answer(202, 'queued', `Analysis of ${toQueue.map((p) => p.name).join(', ')} queued.`, () => {
    const outcomes = toQueue.map((project) => projects.start({ project: project.id, trigger: 'push' })
      .then(async (started) => {
        await started.done;
        const status = started.state.getAnalysisStatus();
        return status.phase === 'error' ? `${project.name}: ${status.error ?? 'the analysis failed'}` : null;
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn(`Analysis after push to ${project.name} could not start: ${message}`);
        return `${project.name}: ${message}`;
      }));
    void inBackground(`Recording delivery ${delivery.id}`, async () => {
      const failures = (await Promise.all(outcomes)).filter((r): r is string => r !== null);
      await updateDelivery(failures.length > 0
        ? { ...delivery, result: 'failed', message: `Analysis failed: ${failures.join('; ')}` }
        : { ...delivery, result: 'analyzed', message: `Analyzed ${toQueue.map((p) => p.name).join(', ')}.` });
    });
  });
}

export async function registerPushHookRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/push-hook', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.send({ data: await hookView() });
  });

  app.post('/api/v1/push-hook/secret', { preHandler: [authMiddleware] }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const secret = await rotatePushSecret(user.username ?? user.id);
    // With the address to give GitHub, in the same answer that shows the secret once
    return reply.status(201).send({ data: { secret, ...(await hookView()) } });
  });

  app.delete('/api/v1/push-hook', { preHandler: [authMiddleware] }, async (_request, reply) => {
    if (!(await disablePushHook())) return reply.status(404).send({ error: 'Not Found', message: 'Re-analysis on push is not on.' });
    return reply.status(204).send();
  });

  app.get('/api/v1/push-hook/deliveries', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const list = await recentDeliveries(50);
    return reply.send({ data: list, total: list.length });
  });

  // What is signed is the exact bytes, so these routes keep the body as text
  await app.register(async (hook) => {
    hook.removeContentTypeParser('application/json');
    hook.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 5 * 1024 * 1024 }, (_req, body, done) => done(null, body));
    // What a host sends is its own to choose: any body, read once it is proven
    hook.post(HOOK_PATH, { schema: { body: {} } }, async (request, reply) => take(request, reply));
    hook.post(FIRST_HOOK_PATH, { schema: { body: {} } }, async (request, reply) => take(request, reply));
  });
}
