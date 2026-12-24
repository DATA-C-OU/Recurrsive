/**
 * @module @recurrsive/server/routes/push-hook
 *
 * Re-analysis on push (see ../push-hook.ts).
 *
 * - GET    /api/v1/push-hook              whether it is on, and the payload URL (admin)
 * - POST   /api/v1/push-hook/secret       generate a new secret, returned once (admin)
 * - DELETE /api/v1/push-hook              turn it off (admin)
 * - GET    /api/v1/push-hook/deliveries   recent deliveries and what was done (admin)
 * - POST   /api/v1/hooks/github           GitHub's delivery (public, verified by signature)
 */

import type { FastifyInstance } from 'fastify';
import { createLogger, generateId, nowISO } from '@recurrsive/core';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { store } from '../store.js';
import { projects } from '../project-states.js';
import { HttpError } from '../http-error.js';
import { inBackground } from '../background.js';
import { INSTANCE } from '../instance.js';
import type { ProjectRecord } from '../project-records.js';
import {
  disablePushHook, projectsForPush, projectsOfRepository, pushHookInfo, recentDeliveries, recordDelivery, rotatePushSecret, updateDelivery,
  verifySignature, type PushDelivery,
} from '../push-hook.js';

const logger = createLogger({ context: { component: 'server:push-hook' } });

const HOOK_PATH = '/api/v1/hooks/github';

interface PushPayload {
  ref?: string;
  deleted?: boolean;
  repository?: { clone_url?: string; html_url?: string; ssh_url?: string; git_url?: string; default_branch?: string; full_name?: string };
}

function header(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Re-analysis on push as every route gives it: whether it is on, since when and by whom, and where GitHub sends deliveries. */
async function hookView() {
  const base = process.env['PUBLIC_URL']?.replace(/\/+$/, '');
  return { ...(await pushHookInfo()), path: HOOK_PATH, url: base ? `${base}${HOOK_PATH}` : null };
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

  // GitHub's deliveries: the signature covers the exact bytes, so this route keeps the body as text.
  await app.register(async (hook) => {
    hook.removeContentTypeParser('application/json');
    hook.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 5 * 1024 * 1024 }, (_req, body, done) => done(null, body));
    // What GitHub sends is GitHub's to choose: any body, read once its signature holds
    hook.post(HOOK_PATH, { schema: { body: {} } }, async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      const verdict = await verifySignature(raw, header(request.headers['x-hub-signature-256']));
      if (verdict === 'off') return reply.status(404).send({ error: 'Not Found', message: 'Re-analysis on push is not turned on for this server.' });
      if (verdict === 'bad') {
        logger.warn('Rejected a push delivery with a missing or wrong signature');
        return reply.status(401).send({ error: 'Unauthorized', message: 'The signature does not match the secret configured on this server.' });
      }

      const event = header(request.headers['x-github-event']) ?? 'unknown';
      let payload: PushPayload;
      try {
        payload = JSON.parse(raw) as PushPayload;
      } catch {
        return reply.status(400).send({ error: 'Bad Request', message: 'The body is not JSON.' });
      }
      const delivery: PushDelivery = {
        id: header(request.headers['x-github-delivery']) ?? generateId(),
        at: nowISO(), event,
        repository: payload.repository?.full_name ?? payload.repository?.html_url ?? null,
        ref: payload.ref ?? null,
        result: 'ignored', message: '', projects: [], instance: INSTANCE,
      };

      /** Record the delivery, then act (only the first time this delivery ID is seen). */
      const answer = async (status: number, result: PushDelivery['result'], message: string, act?: () => void) => {
        Object.assign(delivery, { result, message });
        if (!(await recordDelivery(delivery))) return reply.status(200).send({ result: 'duplicate', message: 'This delivery was already handled.' });
        act?.();
        return reply.status(status).send({ result, message, projects: delivery.projects });
      };

      if (event === 'ping') return answer(200, 'ignored', 'Ping received: deliveries reach this server and are verified.');
      if (event !== 'push') return answer(200, 'ignored', `Only push events start analyses (got ${event}).`);
      const defaultBranch = payload.repository?.default_branch;
      const pushed = payload.ref?.startsWith('refs/heads/') ? payload.ref.slice('refs/heads/'.length) : null;
      if (!defaultBranch || !pushed) return answer(200, 'ignored', `Only pushes to branches are analyzed (got ${payload.ref ?? 'no ref'}).`);
      if (payload.deleted) return answer(200, 'ignored', 'The branch was deleted.');

      const r = payload.repository!;
      const urls = [r.clone_url, r.html_url, r.ssh_url, r.git_url];
      const all = await store.all<ProjectRecord>('projects');
      if (projectsOfRepository(all, urls).length === 0) {
        return answer(200, 'ignored', `No project here has the repository ${r.full_name ?? r.html_url ?? ''}; add it under Projects first.`);
      }
      const tracking = projectsForPush(all, urls, pushed, defaultBranch);
      if (tracking.length === 0) return answer(200, 'ignored', `No project here tracks the branch ${pushed} of ${r.full_name ?? 'this repository'}.`);
      delivery.projects = tracking.map((p) => ({ id: p.id, name: p.name }));
      const toQueue = tracking.filter((p) => !projects.isWaiting(p));
      if (toQueue.length === 0) return answer(202, 'already_queued', `An analysis of ${tracking.map((p) => p.name).join(', ')} is already waiting; it will include this push.`);
      try {
        projects.assertCanQueue();
      } catch (err) {
        if (err instanceof HttpError) return answer(err.statusCode, 'failed', `Not queued: ${err.message}`);
        throw err;
      }

      // Queued: the delivery is answered now, the analyses run when their turn comes, and the delivery
      // says how they ended (a restart before then closes it as interrupted, at the next boot)
      return answer(202, 'queued', `Analysis of ${toQueue.map((p) => p.name).join(', ')} queued.`, () => {
        const outcomes = toQueue.map((project) => projects.start({ gitUrl: project.repository, branch: project.branch ?? null, trigger: 'push' })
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
    });
  });
}
