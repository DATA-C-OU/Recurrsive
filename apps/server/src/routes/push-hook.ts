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
import type { ProjectRecord } from '../project-records.js';
import {
  disablePushHook, projectForPush, pushHookInfo, recentDeliveries, recordDelivery, rotatePushSecret, updateDelivery,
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

export async function registerPushHookRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/push-hook', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const base = process.env['PUBLIC_URL']?.replace(/\/+$/, '');
    return reply.send({
      data: { ...(await pushHookInfo()), path: HOOK_PATH, url: base ? `${base}${HOOK_PATH}` : null },
    });
  });

  app.post('/api/v1/push-hook/secret', { preHandler: [authMiddleware] }, async (request, reply) => {
    const user = (request as typeof request & { user: AuthUser }).user;
    const secret = await rotatePushSecret(user.username ?? user.id);
    return reply.status(201).send({ data: { secret, ...(await pushHookInfo()) } });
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
    hook.post(HOOK_PATH, async (request, reply) => {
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
        result: 'ignored', message: '', project: null,
      };

      /** Record the delivery, then act (only the first time this delivery ID is seen). */
      const answer = async (status: number, result: PushDelivery['result'], message: string, act?: () => void) => {
        Object.assign(delivery, { result, message });
        if (!(await recordDelivery(delivery))) return reply.status(200).send({ result: 'duplicate', message: 'This delivery was already handled.' });
        act?.();
        return reply.status(status).send({ result, message, ...(delivery.project ? { project: delivery.project } : {}) });
      };

      if (event === 'ping') return answer(200, 'ignored', 'Ping received: deliveries reach this server and are verified.');
      if (event !== 'push') return answer(200, 'ignored', `Only push events start analyses (got ${event}).`);
      const branch = payload.repository?.default_branch;
      if (!branch || payload.ref !== `refs/heads/${branch}`) return answer(200, 'ignored', `Only pushes to the default branch (${branch ?? 'unknown'}) are analysed.`);
      if (payload.deleted) return answer(200, 'ignored', 'The branch was deleted.');

      const r = payload.repository!;
      const project = projectForPush(await store.all<ProjectRecord>('projects'), [r.clone_url, r.html_url, r.ssh_url, r.git_url]);
      if (!project) return answer(200, 'ignored', `No project here has the repository ${r.full_name ?? r.html_url ?? ''}; add it under Projects first.`);
      delivery.project = { id: project.id, name: project.name };
      if (projects.isWaiting(project.repository)) return answer(202, 'already_queued', `An analysis of ${project.name} is already waiting; it will include this push.`);

      // Queued: the delivery is answered now, the analysis runs when its turn comes
      return answer(202, 'queued', `Analysis of ${project.name} queued.`, () => {
        void projects.start({ gitUrl: project.repository, trigger: 'push' })
          .then((started) => started.done)
          .catch(async (err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            logger.warn(`Analysis after push to ${project.name} could not start: ${message}`);
            await updateDelivery({ ...delivery, result: 'failed', message });
          });
      });
    });
  });
}
